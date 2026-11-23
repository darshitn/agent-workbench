---
name: mvp-polish
description: Audit and polish an existing application for an MVP release. Use for requests that combine workflow improvements, regression testing, and packaging or release readiness.
---

# Polish an MVP

Start with the actual launch command, saved data format, and installer configuration. Pick the user journey most likely to fail on a fresh machine. Walk it once before deciding what to change.

For each defect, record the triggering input, the visible failure, and the owning code. Fix the smallest complete workflow. Exercise it again through the UI, then repeat with missing prerequisites and a previously saved profile. Use isolated fixture data for destructive, account, or upgrade flows.

After repairs, choose an improvement from the observed friction. Favor work that removes a repeated step or preserves a user's work across restart. Recheck neighboring flows that share the changed state.

For desktop releases, verify the packaged renderer and native dependencies from the distribution. Inspect the target architecture, executable permissions and bundled resources. Keep separate results for build, native launch, installation, signing, and update delivery. Identify any target that still needs a real machine.

Before handing off, review the staged paths for credentials, real session data, and generated binaries. Keep source, tests and release instructions reproducible. Group commits by independently understandable outcomes. Report the artifact locations and remaining release gates.
