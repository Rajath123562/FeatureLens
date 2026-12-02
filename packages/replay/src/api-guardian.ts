export interface ApiFieldDef {
  name: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  required: boolean;
  nullable?: boolean;
  fields?: ApiFieldDef[];
}

export interface ApiContractSchema {
  method: string;
  route: string;
  expectedStatus: number;
  responseFields: ApiFieldDef[];
}

export interface ApiEvaluationViolation {
  field?: string;
  type:
    | "MISSING_REQUIRED"
    | "TYPE_MISMATCH"
    | "UNEXPECTED_STATUS"
    | "SCHEMA_MUTATION";
  message: string;
  breaking: boolean;
}

export interface ApiGuardianResult {
  route: string;
  method: string;
  verdict: "PASS" | "FAIL";
  violations: ApiEvaluationViolation[];
  additiveFields: string[];
}

export class ApiContractGuardian {
  private validateObjectFields(
    defs: ApiFieldDef[],
    payload: Record<string, unknown>,
    prefix: string,
    violations: ApiEvaluationViolation[],
    additiveFields: string[],
  ): void {
    for (const field of defs) {
      const fqName = prefix ? `${prefix}.${field.name}` : field.name;
      const hasProp = Object.prototype.hasOwnProperty.call(payload, field.name);
      const actualVal = payload[field.name];

      if (!hasProp || actualVal === undefined) {
        if (field.required) {
          violations.push({
            field: fqName,
            type: "MISSING_REQUIRED",
            message: `Required response field '${fqName}' is missing`,
            breaking: true,
          });
        }
        continue;
      }

      if (actualVal === null) {
        if (!field.nullable) {
          if (field.required) {
            violations.push({
              field: fqName,
              type: "TYPE_MISMATCH",
              message: `Non-nullable field '${fqName}' returned null`,
              breaking: true,
            });
          }
        }
        continue;
      }

      const actualType = Array.isArray(actualVal) ? "array" : typeof actualVal;
      if (actualType !== field.type) {
        violations.push({
          field: fqName,
          type: "TYPE_MISMATCH",
          message: `Field '${fqName}' type altered from '${field.type}' to '${actualType}'`,
          breaking: true,
        });
      } else if (
        field.type === "object" &&
        field.fields &&
        typeof actualVal === "object"
      ) {
        this.validateObjectFields(
          field.fields,
          actualVal as Record<string, unknown>,
          fqName,
          violations,
          additiveFields,
        );
      }
    }

    const contractFieldNames = new Set(defs.map((f) => f.name));
    for (const key of Object.keys(payload)) {
      if (!contractFieldNames.has(key)) {
        additiveFields.push(prefix ? `${prefix}.${key}` : key);
      }
    }
  }

  public evaluateResponse(
    contract: ApiContractSchema,
    actualStatus: number,
    actualPayload: Record<string, unknown>,
  ): ApiGuardianResult {
    const violations: ApiEvaluationViolation[] = [];
    const additiveFields: string[] = [];

    if (actualStatus !== contract.expectedStatus) {
      violations.push({
        type: "UNEXPECTED_STATUS",
        message: `Expected HTTP ${contract.expectedStatus}, received HTTP ${actualStatus}`,
        breaking: true,
      });
    }

    if (
      !actualPayload ||
      typeof actualPayload !== "object" ||
      Array.isArray(actualPayload)
    ) {
      violations.push({
        type: "SCHEMA_MUTATION",
        message: "Response root payload must be a JSON object",
        breaking: true,
      });
    } else {
      this.validateObjectFields(
        contract.responseFields,
        actualPayload,
        "",
        violations,
        additiveFields,
      );
    }

    const verdict = violations.some((v) => v.breaking) ? "FAIL" : "PASS";

    return {
      route: contract.route,
      method: contract.method,
      verdict,
      violations,
      additiveFields,
    };
  }
}
