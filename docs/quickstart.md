# Quickstart Guide

This guide walks through setting up FeatureLens on a real React/Vite and Express application.

## Prerequisites

- Node.js v24.0.0 or higher
- npm v10.0.0 or higher
- Git repository initialized in project root

## Step 1: Install FeatureLens

```bash
npm install --save-dev featurelens
```

## Step 2: Initialize Configuration

Run `init` to automatically detect your application structure:

```bash
npx featurelens init --url http://127.0.0.1:5173
```

This generates a `featurelens.config.json` in your project root.

## Step 3: Grant Local Trust

Because FeatureLens manages local development servers, execution requires explicit approval:

```bash
npx featurelens trust
```

This records a cryptographically secure hash of your repository in local SQLite storage.

## Step 4: Launch the Workbench

```bash
npx featurelens open
```

This starts the local loopback server and opens your project in Chromium with the FeatureLens recording instrument attached.

## Step 5: Record & Assert

1. Perform the user workflow in the browser (e.g. adding an item to cart and checking out).
2. Click on the element you want to assert on (e.g. Order Confirmation text).
3. Choose an assertion type (e.g. `text_contains: Order Confirmed!`).
4. Click **Save & Protect Workflow**.

## Step 6: Verify Impact & Regressions

Make a code change in your source code, then run:

```bash
npx featurelens impact
npx featurelens check
```

FeatureLens will analyze git changes, select only affected workflows, and replay assertions to verify that no regressions were introduced.
