# Contributing to FeatureLens

Thank you for your interest in contributing to FeatureLens!

## Code of Conduct

Please read and adhere to our [Code of Conduct](file:///CODE_OF_CONDUCT.md).

## Development Setup

```bash
# Clone the repository
git clone https://github.com/featurelens/featurelens.git
cd featurelens

# Install locked dependencies
npm ci

# Run test suites
npm run test:unit
npm run test:integration
npm run test:security

# Typecheck and format
npm run typecheck
npm run format:check
```

## Pull Request Guidelines

1. Every code change must be accompanied by automated tests.
2. Changes affecting core analysis logic must preserve or improve benchmark recall and precision targets.
3. UI modifications must comply with `specs/10-design-system.md` and pass the Unslop design gate.
4. Keep commit messages clear, scoped, and descriptive.
