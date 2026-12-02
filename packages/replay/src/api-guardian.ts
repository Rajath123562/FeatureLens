export interface ApiFieldDef {
  name: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  required: boolean;
}

export interface ApiContractSchema {
  method: string;
  route: string;
  expectedStatus: number;
  responseFields: ApiFieldDef[];
}

export interface ApiEvaluationViolation {
  field?: string;
  type: "MISSING_REQUIRED" | "TYPE_MISMATCH" | "UNEXPECTED_STATUS" | "SCHEMA_MUTATION";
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
  /**
   * Compares an actual API response payload against the versioned API contract.
   * Catches breaking changes while permitting backward-compatible additive fields.
   */
  public evaluateResponse(
    contract: ApiContractSchema,
    actualStatus: number,
    actualPayload: Record<string, unknown>
  ): ApiGuardianResult {
    const violations: ApiEvaluationViolation[] = [];
    const additiveFields: string[] = [];

    // 1. Status code check
    if (actualStatus !== contract.expectedStatus) {
      violations.push({
        type: "UNEXPECTED_STATUS",
        message: `Expected HTTP ${contract.expectedStatus}, received HTTP ${actualStatus}`,
        breaking: true
      });
    }

    // 2. Validate expected contract fields
    for (const field of contract.responseFields) {
      const actualVal = actualPayload[field.name];

      if (actualVal === undefined || actualVal === null) {
        if (field.required) {
          violations.push({
            field: field.name,
            type: "MISSING_REQUIRED",
            message: `Required response field '${field.name}' is missing`,
            breaking: true
          });
        }
      } else {
        // Type check
        const actualType = Array.isArray(actualVal) ? "array" : typeof actualVal;
        if (actualType !== field.type) {
          violations.push({
            field: field.name,
            type: "TYPE_MISMATCH",
            message: `Field '${field.name}' type altered from '${field.type}' to '${actualType}'`,
            breaking: true
          });
        }
      }
    }

    // 3. Check for additive fields
    const contractFieldNames = new Set(contract.responseFields.map((f) => f.name));
    for (const key of Object.keys(actualPayload)) {
      if (!contractFieldNames.has(key)) {
        additiveFields.push(key);
      }
    }

    const verdict = violations.some((v) => v.breaking) ? "FAIL" : "PASS";

    return {
      route: contract.route,
      method: contract.method,
      verdict,
      violations,
      additiveFields
    };
  }
}
