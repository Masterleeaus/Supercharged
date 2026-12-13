# Mastra attribution

Status: records the licence position for the VoltAgent and Mastra work on this repository. Owner of this file: the VoltAgent docs owner (issue #390).

## Position

- No Mastra source code is copied into `server/` or `tests/`. Every file under `server/integrations/voltagent/` says it is original TitanZero code. Where an adapter ports a Mastra idea, the file names the gap it closes and states that no Mastra code is copied.
- The reference snapshot in `source/mastra-apache-only/` holds only Apache-2.0 files from Mastra. It is reference material. Do not import from it.
- No `@mastra/*` import exists in tracked code. `scripts/check-voltagent-licence.mjs` (`npm run check:licence`) fails the build if one appears, or if a tracked path under an `ee/` folder appears.
- `MASTRA_LICENSE_KEY` must never be set. Mastra core checks for it.

## If Apache-2.0 code is copied later

1. Copy only the named file or function. Keep its original copyright and Apache header.
2. Add a row to the table below with the source path, the upstream commit or snapshot date, and the local file that holds the copy.
3. Add a note at the top of the local file that names the upstream source and the licence.
4. Re-run `npm run check:licence`.

## Copy record

| Local file | Upstream source | Copied code | Date |
| --- | --- | --- | --- |
| (none) | (none) | No Mastra code copied to date | 2026-11-18 |

## Source

- Snapshot: `source/mastra-apache-only/README.md` (Apache-2.0 files only, `ee/` removed).
- Copyright line as stated in that README: Copyright (c) 2025 Kepler Software, Inc. Apache-2.0 files keep their original headers.

## Licence of the files named here

Mastra is at https://github.com/mastra-ai/mastra. Licence: Apache License 2.0 for the Apache-2.0 files named here. Only Apache-2.0 files are used. Files under any `ee/` folder are under the Mastra Enterprise Edition License. They are not stored, copied or shipped in this repository, and the licence gate (`scripts/check-voltagent-licence.mjs`) fails if one appears.

## Cohere reranker (issue #380)

This page records where the VoltAgent Phase 1 reranker comes from and what was taken from it.

### Source

- Project: https://github.com/mastra-ai/mastra
- File read: `packages/rag/src/rerank/relevance/cohere/index.ts`
- Commit read: `b9d38c73982210c6564ee8a33d992a238e29a20b` (shallow clone, 2026-11-18)
- Licence: Apache License 2.0, Copyright (c) 2025 Kepler Software, Inc. The file is outside the `ee/` directories, so the Apache-2.0 terms apply.

### Our module

- `server/integrations/voltagent/rerank/cohere-reranker.ts`
- Tests: `tests/integrations/voltagent/rerank.test.mjs` (11 tests, fetch mocked, no network)
- Guard test for this page: `tests/integrations/voltagent/rerank-attribution.test.mjs`

### What we follow from the Mastra file

- The endpoint: `POST {base}/v2/rerank`.
- The default model name and the Bearer authorization header.
- The request fields `model`, `query`, `documents` and `top_n`.
- The response shape `results[] { index, relevance_score }`.
- An API key is required before any request is sent.

### Differences (our code is not a verbatim copy)

- Mastra scores one document per call (`documents: [text]`, `top_n: 1`). Our module sends a whole list and returns every result sorted by score.
- Mastra returns one number. Our module returns `{ index, score }` items.
- Our module checks each response field and throws fixed error codes (`rerank_failed`, `rerank_timeout`, `rerank_response_invalid`, `rerank_input_invalid`). Errors never include the key or the response body.
- Our module adds a timeout (default 10 s), input limits (2000 query characters, 1000 documents) and an injectable fetch.

### Not verified

- The live Cohere API is not called. The response shape follows the Mastra file, not a live check.

### Copied code

- No Mastra source is copied verbatim. The attribution covers the endpoint and response shape that the module follows.
