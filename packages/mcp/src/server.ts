import { Readable, Writable } from "node:stream";
import readline from "node:readline";
import { JsonRpcRequest, JsonRpcResponse } from "./types.js";
import { TOOLS, handleToolCall, ToolContext } from "./tools.js";

/**
 * Standard Model Context Protocol (MCP) server over stdio (FL-25).
 * Strictly formats JSON-RPC 2.0 messages over stdout.
 * Strictly redirects all logging to stderr.
 */
export class McpServer {
  private rl: readline.Interface | null = null;

  constructor(
    private readonly context: ToolContext,
    private readonly input: Readable = process.stdin,
    private readonly output: Writable = process.stdout
  ) {}

  public start(): void {
    this.rl = readline.createInterface({
      input: this.input,
      output: undefined,
      terminal: false,
    });

    this.rl.on("line", async (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;

      try {
        const request: JsonRpcRequest = JSON.parse(trimmed);
        const response = await this.handleMessage(request);
        if (response) {
          this.output.write(JSON.stringify(response) + "\n");
        }
      } catch (err: any) {
        process.stderr.write(`[MCP Error] Failed to process message: ${err.message}\n`);
        const errResponse: JsonRpcResponse = {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32700,
            message: "Parse error",
          },
        };
        this.output.write(JSON.stringify(errResponse) + "\n");
      }
    });
  }

  public stop(): void {
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
  }

  public async handleMessage(request: JsonRpcRequest): Promise<JsonRpcResponse | null> {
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
        if (callResult.content[0] && callResult.content[0].text.length > 64 * 1024) {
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
