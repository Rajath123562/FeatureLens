# ADR 003: Threat Model, Trust Boundaries, and Security Architecture

- **Status**: Approved
- **Date**: 2026-11-24
- **Deciders**: Lead Software Architect, Security Reviewer

## Context

FeatureLens interacts with target user code, inspects web pages, runs replay flows, and serves a local workbench. Untrusted web content or malicious repositories must not be allowed to execute arbitrary commands, escape paths, leak sensitive credentials, or tamper with approved verification baselines.

## Decision

1. **Loopback Only**: Server binds strictly to `127.0.0.1` on dynamically allocated ports with Host/Origin validation.
2. **Capability-Based Tokens**: Random in-memory session tokens generated at launch and passed via URL fragment (stripped immediately), never in query parameters or logged. Separate capability token for Node SDK collector.
3. **Strict Process Execution**: No arbitrary shell command strings. All subprocesses spawned using array-argument forms (`spawn(file, args, { shell: false })`) with platform-safe Windows argument escaping.
4. **Path Sanitization**: Canonical realpath verification for all project-relative files; strict rejection of `..` traversal, UNC paths, and symlink escapes.
5. **Zero Remote Telemetry**: Default offline operation; no tracking, remote analytics, external fonts, or cloud calls.
6. **Redaction by Default**: Positive allowlists for captured fields. Request/response bodies, query parameters, auth headers, and password/payment inputs are masked before persistence.

## Consequences

- Secure local workbench resisting CSRF, DNS rebinding, and injection attacks.
- Confidential developer source code and runtime data remain strictly local.
