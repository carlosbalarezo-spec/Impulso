# Alpha 0.3 — Live Intelligence Pilot

Alpha 0.3 is a local-only Profile Anamnesis pilot. It minimally extends the
Alpha 0.2 radial experience with live/deterministic provenance, provider/model/
reasoning status, credential availability, relevant-data consent, and secondary
run diagnostics. It is not a public deployment and does not begin Phase 4.

## Start and prepare

```powershell
npm.cmd run alpha:start
npm.cmd run alpha:status
```

Open `http://127.0.0.1:3101`. In **Proveedor de modelo**:

1. select the provider chosen by the user;
2. enter its exact model and endpoint when applicable;
3. choose a normalized reasoning level (Balanced is the conservative initial
   human-test default unless the validated model policy needs more);
4. choose **Session only** unless encrypted storage is intentional;
5. enter the API key in the BYOK form only;
6. save and test the connection;
7. acknowledge unknown/stale pricing if and only if the user accepts that risk;
8. acknowledge Lane A cost and run the synthetic live smoke.

Never paste or pass the key to Codex, a terminal argument, source, Git, docs, or
test fixtures. The UI and commands expose only provider/model, masked suffix,
storage/availability, and probe/smoke state.

## Human run

Create a fresh Profile manually (for example, `Live AI Test`). Do not select or
modify `Dato contra relato`. Start Anamnesis only after accepting the notice
that the selected provider receives the minimum relevant interview context.
Answer naturally; do not manufacture contradictions or adversarial content.

After two or three answers:

```powershell
npm.cmd run alpha:stop
npm.cmd run alpha:start
```

Return to the same Profile. With Session only, reconnect the credential in the
BYOK form and rerun the probe and Lane A; this is required behavior, not a
failure. Continue until identity synthesis creates a draft. Inspect evidence,
inferences, unresolved items, and contradictions; then approve directly if the
draft genuinely needs no revision, or request one revision and approve later.
ReviewTask cannot be bypassed.

Use `npm.cmd run alpha:live:report` for secondary technical diagnostics, then
complete the separate human evaluation. If no contradiction emerged, record:
“No natural contradiction observed during this live run.”

## Current limitations

- One successfully tested provider/model is enough; comparison is prepared but
  never automatic and actual interview replay requires explicit consent.
- Session secrets intentionally disappear on application-runtime restart.
- Provider billing categories and prices vary; missing data remains `not
  reported`, and unknown/stale prices are not invented.
- No streaming optimization, production authentication/TLS, public hosting,
  provider-funded billing, or Phase 4 workflow is included.
