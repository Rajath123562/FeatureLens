# Security Policy

## Supported Versions

| Version | Supported |
| :------ | :-------- |
| 1.0.x   | Yes       |
| < 1.0   | No        |

## Reporting a Vulnerability

If you discover a security vulnerability within FeatureLens, please DO NOT open a public GitHub issue.

Please report vulnerabilities privately by emailing `security@featurelens.local` or opening a private security advisory on GitHub. Include:

1. Detailed description of the vulnerability and attack vector.
2. Minimal reproduction steps or proof-of-concept repository.
3. Assessment of potential impact (e.g. arbitrary command execution, path traversal, token exfiltration).

We will acknowledge receipt within 48 hours and provide updates as the fix is developed.

## Security Architecture & Guarantees

- **Local-First Boundary**: FeatureLens never transmits source code, traces, or runtime data to external cloud services or third-party servers.
- **Trust Isolation**: Target project code execution is gated behind explicit user trust approval (`featurelens trust`).
- **Secret Redaction**: Password fields and authorization headers are masked in-memory before persisting to disk.
