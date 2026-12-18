# Review the bilingual AI Lab

The review build serves the complete portfolio at [home](http://127.0.0.1:8771/), [Orchestra](http://127.0.0.1:8771/lab/) and [LeadPilot](http://127.0.0.1:8771/lab/intake/). Add /he before the route for Hebrew. The approved production domain is unchanged.

## Start a prepared checkout

Run `npm run review` at the repository root, or open Review.cmd on Windows. Leave the terminal open while testing and stop with Ctrl+C. Port 8771 serves the website and API together. Port 18761 is for the bundled model server only. If the server is already up, use the links above. Run `npm run build` after changing the site.

## One-time Windows x64 setup for a new checkout

Use Node 24.13 or newer in the 24 series, Python 3.12, uv, PowerShell 7 and an up-to-date graphics driver with Vulkan. The setup script uses curl.exe and checks SHA-256 hashes before extraction. Allow approximately 2.5 GB for model weights alone.

```powershell
npm ci
uv venv --python 3.12 .venv
uv pip install -r orchestra/requirements.txt
npm run setup:model
npm run build
npm run review
```

The runtime uses [llama.cpp build 13435](https://github.com/ggml-org/llama.cpp/releases/tag/b13435) and [Qwen3 4B Instruct 2507 in GGUF format](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/tree/a06e946bb6b655725eafa393f4a9745d460374c9). Neither the binaries nor the weights belong in Git. On other systems supply llama-server on PATH, download the same Q4_K_M weights to .models/qwen.gguf and verify the digest in scripts/setup-model.ps1. Review uses a per-process token for inference. No provider credentials are required.

## Suggested walkthrough

1. Open the English or Hebrew lab. A green local model status means custom messages are enabled. Inspect a visit on the map and its route on the timeline.
2. Select Sick day. Run the planner, inspect the alternative assignments, compare the original schedule, then expand How it works for tool inputs and outputs.
3. Set the cost cap to zero. Investigate unresolved visits and preview the verified recovery offer. It never changes a limit silently.
4. Reset and enter “Amir is sick today. No overtime. Keep it under 150 shekels.” Then add “Cancel visit J05 too.” Review the selected plan, draft notices and manual handoffs before approving.
5. Reset and try the parts shortage with the default event deselected. Check why some calls remain uncovered. The benchmark table uses the first verified plan in each saved run.
6. Open LeadPilot, use the studio example, change the hourly rate, generate a brief, answer a follow-up and review the revised estimate. Try creating a task, changing the local opportunity stage and downloading the calendar event or Markdown. Transferring an approved draft fills the contact form. The separate Send button is a real email action. Do not submit test data.

## System boundaries

- The interactive lab uses a single loopback FastAPI process. All customers and service calls are synthetic. Automatic outbound messages, live traffic, external calendars and real operational writes are disabled. Test with fictional inputs. No external model requests are made.
- Free text is mapped to the supported day and event types. Unsupported or ambiguous requests may need clarification. Model outputs can be mistaken. Inspect the interpreted events, budget, schedule and handoffs. A worker absence lasts the whole shift, a stock incident empties the van, a new outage is a fixed downtown fiber visit and the delay applies to incoming downtown trips. Travel is an estimate. No claim of globally optimal routes is made.
- GET /api/lab reads the board and model status. POST /api/plan streams step, result and failure events. Structured scenarios bypass inference. For a follow-up, the prior run capability binds its incidents. The optimizer enforces windows, qualifications, part counts, return travel, cost and overtime. Each alternative is independently checked. Recovery probes cannot be applied directly.
- POST /api/approve accepts only the run capability, plan ID and boolean confirmation. It verifies the stored candidate, records an isolated board, handoffs and drafts, and returns a repeatable receipt. The active review process keeps at most 64 runs and refuses approval after one hour. Reset opens a clean day. No live dispatch system is connected.
- The in-process MCP registry exposes typed read, planning and drafting tools. Run `python -m orchestra.tools` in the project environment for a stdio MCP server. Approval is outside the model's tool set.
- POST /api/intake accepts a brief, language, rate and up to six answers. The model extracts requirements. Python calculates time and cost from seven explicit example ranges. An invalid structured answer can trigger one bounded retry. The browser keeps the draft and meeting record in memory until reset or exit.
- The local server is for a single reviewer. Public multi-tenant hosting would require a separate backend deployment, identity and tenancy, quotas, observability and privacy review. GitHub Pages serves only static content. Without the API, users can explore clearly marked saved solver runs and bilingual examples. No inference or approval is implied by replay mode.
- Regenerate the dispatch snapshots with `python -m orchestra.record` before rebuilding. The map is locally hosted with credits in the image metadata and on the map.

## Verification

```powershell
.venv/Scripts/python -m pytest orchestra -q
npm run check
npm run build
npx playwright install --only-shell chromium
npm test
```

For the full model path, start the review server in a separate terminal, then run this from the repository root.

```powershell
$env:BASE_URL='http://127.0.0.1:8771'
$env:LAB_LIVE='1'
$env:LAB_MODEL='1'
npx playwright test tests/local-model.spec.ts tests/orchestra.spec.ts --workers=1
```

These browser tests restrict the live model path to loopback and block outbound submissions. The branch workflow checks the Python service, static site, replay and local solver. Full model checks run on the review machine.
