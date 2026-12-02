// Package tracker - kay.agent entrypoint.
// This target only contributes the "Where are my packages" skill. The skill reads mail through the
// session's own read-only gmail:// and outlook:// tools; there is no tool code here.

import type { KayAgentActivate } from "@bonsai/plugin-sdk/kay-agent";

export const activate: KayAgentActivate = () => ({});

export default activate;
