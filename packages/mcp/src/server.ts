import { Readable, Writable } from "node:stream";
import { JsonRpcRequest, JsonRpcResponse } from "./types.js";
import { TOOLS, handleToolCall, ToolContext } from "./tools.js";

/**
 * Standard Model Context Protocol (MCP) server over stdio (FL-25).
 * Strictly formats JSON-RPC 2.0 messages over stdout.
 * Strictly redirects all logging to stderr.
 */
const MAX_MCP_LINE_BYTES = 1024 * 1024; // 1 MiB strict line safety limit

export class McpServer {
  private dispatchQueue: Promise<void> = Promise.resolve();
  private lineBuffer = "";
  private droppingOversize = false;
  private onDataHandler: ((chunk: Buffer | string) => void) | null = null;
  private onEndHandler: (() => void) | null = null;

  constructor(
    private readonly context: ToolContext,
    private readonly input: Readable = process.stdin,
    private readonly output: Writable = process.stdout,
  ) {}

  private enqueueLine(rawLine: string): void {
    this.dispatchQueue = this.dispatchQueue
      .then(async () => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;

        if (Buffer.byteLength(trimmed, "utf8") > MAX_MCP_LINE_BYTES) {
          this.writeError(
            null,
            -32600,
            "Invalid Request: frame exceeds 1 MiB limit",
          );
          return;
        }

        let parsed: any;
        try {
          parsed = JSON.parse(trimmed);
        } catch (err: any) {
          process.stderr.write(
            `[MCP Error] Failed to parse message: ${err.message}\n`,
          );
          this.writeError(null, -32700, "Parse error");
          return;
        }

        if (
          !parsed ||
          typeof parsed !== "object" ||
          Array.isArray(parsed) ||
          parsed.jsonrpc !== "2.0" ||
          typeof parsed.method !== "string" ||
          parsed.method.length === 0
        ) {
          const reqId =
            parsed &&
            typeof parsed === "object" &&
            (typeof parsed.id === "string" || typeof parsed.id === "number")
              ? parsed.id
              : null;
          this.writeError(reqId, -32600, "Invalid JSON-RPC 2.0 Request");
          return;
        }

        try {
          const response = await this.handleMessage(parsed as JsonRpcRequest);
          if (response) {
            this.output.write(JSON.stringify(response) + "\n");
          }
        } catch (err: any) {
          process.stderr.write(
            `[MCP Error] Unhandled error: ${err?.message ?? err}\n`,
          );
          this.writeError(parsed.id ?? null, -32603, "Internal error");
        }
      })
      .catch(() => {
        // Queue chain stays alive across unexpected write failures
      });
  }

  private writeError(
    id: string | number | null,
    code: number,
    message: string,
  ): void {
    const errResponse: JsonRpcResponse = {
      jsonrpc: "2.0",
      id,
      error: { code, message },
    };
    this.output.write(JSON.stringify(errResponse) + "\n");
  }

  public start(): void {
    this.lineBuffer = "";
    this.droppingOversize = false;

    this.onDataHandler = (chunk: Buffer | string) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      let start = 0;
      while (start < text.length) {
        const nl = text.indexOf("\n", start);
        if (nl === -1) {
          const tail = text.slice(start);
          if (!this.droppingOversize) {
            if (
              Buffer.byteLength(this.lineBuffer, "utf8") +
                Buffer.byteLength(tail, "utf8") >
              MAX_MCP_LINE_BYTES
            ) {
              this.lineBuffer = "";
              this.droppingOversize = true;
              this.writeError(
                null,
                -32600,
                "Invalid Request: line exceeds 1 MiB limit",
              );
            } else {
              this.lineBuffer += tail;
            }
          }
          break;
        }
        const segment = text.slice(start, nl);
        start = nl + 1;
        if (this.droppingOversize) {
          this.droppingOversize = false;
          this.lineBuffer = "";
          continue;
        }
        const fullLine = this.lineBuffer + segment;
        this.lineBuffer = "";
        this.enqueueLine(fullLine);
      }
    };

    this.onEndHandler = () => {
      if (!this.droppingOversize && this.lineBuffer.trim().length > 0) {
        const rem = this.lineBuffer;
        this.lineBuffer = "";
        this.enqueueLine(rem);
      }
    };

    this.input.on("data", this.onDataHandler);
    this.input.on("end", this.onEndHandler);
  }

  public stop(): void {
    if (this.onDataHandler) {
      this.input.off("data", this.onDataHandler);
      this.onDataHandler = null;
    }
    if (this.onEndHandler) {
      this.input.off("end", this.onEndHandler);
      this.onEndHandler = null;
    }
  }

  public async handleMessage(
    request: JsonRpcRequest,
  ): Promise<JsonRpcResponse | null> {
    const { id, method, params } = request;

    switch (method) {
      case "initialize": {
        return {
          jsonrpc: "2.0",
          id: id ?? null,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: {
              tools: {},
            },
            serverInfo: {
              name: "featurelens-mcp",
              version: "1.0.0",
            },
          },
        };
      }

      case "notifications/initialized": {
        // Client initialized confirmation, no response required
        return null;
      }

      case "tools/list": {
        return {
          jsonrpc: "2.0",
          id: id ?? null,
          result: {
            tools: TOOLS,
          },
        };
      }

      case "tools/call": {
        const name = params?.name;
        const toolParams = params?.arguments || {};

        if (!name) {
          return {
            jsonrpc: "2.0",
            id: id ?? null,
            error: {
              code: -32602,
              message: "Missing tool name in tools/call",
            },
          };
        }

        const callResult = await handleToolCall(name, toolParams, this.context);

        // Cap text output size to 64 KiB (Spec 12)
        if (
          callResult.content[0] &&
          callResult.content[0].text.length > 64 * 1024
        ) {
          callResult.content[0].text =
            callResult.content[0].text.slice(0, 64 * 1024) +
            "\n... [Result truncated at 64 KiB safety limit]";
        }

        return {
          jsonrpc: "2.0",
          id: id ?? null,
          result: callResult,
        };
      }

      default: {
        return {
          jsonrpc: "2.0",
          id: id ?? null,
          error: {
            code: -32601,
            message: `Method not found: ${method}`,
          },
        };
      }
    }
  }
}
