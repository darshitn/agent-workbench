# Agent Workbench landing-page brief

## Audience and decision

Write for a developer who already uses Codex or another terminal-based coding tool and moves between local repositories. The visitor needs to decide whether keeping profiles, conversations, shells, and skills together is worth installing a desktop preview. A successful visit ends at the correct installer, or with an informed decision to wait for a signed release.

## Naming recommendation

Keep **Agent Workbench** on the preview page and in the shipped app. For a broader public launch, shortlist **Benchrelay**. “Bench” retains the idea of a working surface and “relay” suggests handing context between profiles. **Shellfolio** is an alternative if project organization becomes the main story, although “folio” may suggest a portfolio site. Both are creative candidates with unverified domain, package, and trademark availability.

There is a concrete discoverability issue with the current name. A separate project already uses Agent Workbench for a similar multi-CLI desktop interface. Another uses it for a repository evidence tool. Before committing to a rename, test whether developers can spell the candidate after hearing it, recall it the next day, and explain the product from the name plus its descriptor. Check search results, app stores, domains and marks in the launch markets. Keep update identity, data paths and installer continuity in the engineering migration plan. [Comparable desktop project](https://github.com/cvelasquez/agent-workbench) · [Repository evidence tool](https://github.com/Auriora/agent-workbench)

## Research translated into design decisions

| Reference | What to learn | Application here |
| --- | --- | --- |
| [Conductor](https://www.conductor.build/) | A concrete job, immediate action, and recognizable agents make the offer legible. | Demonstrate switching projects with a terminal still running. Cloud sandboxes, team collaboration and adoption figures belong to Conductor. |
| [Zed](https://zed.dev/) | Real editor contents show what using the tool feels like. | Use the actual Workbench workspace capture, with a separate usage view and readable full-size images. |
| [Warp](https://www.warp.dev/) | Product-specific actions distinguish a terminal download from infrastructure offerings. | Route desktop visitors to Windows x64 or the appropriate Mac architecture. Enterprise navigation and sales forms add friction here. |
| [W3C interaction animation guidance](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) | Visitors should be able to suppress incidental motion. | Honor system reduced motion for preview changes, scrolling and button feedback. Keep the selected control and caption meaningful with motion disabled. |

## Section criteria and acceptance checks

| Area | Fit | Requirement and check |
| --- | --- | --- |
| Navigation | Essential | Visible brand, Tour and Downloads. Both anchors land on the named content. The skip link reaches the main landmark. |
| Hero | Essential | Lead with switching projects while retaining the terminal. Within the first screen a desktop visitor should recognize the product category, see the interface, and find the download action. |
| Product evidence | Essential | Lead with the real workspace. Switch to Usage to inspect limits and daily totals. Label fixture data as a sample, update the caption and alt text, and let visitors open the original image. |
| Workflow | Essential | Explain parallel project shells, returning to a saved Codex chat, cross-profile handoff, and the chosen skills directory. Distinguish Codex-specific features from generic CLI support. |
| Compatibility | Essential | Show Windows x64, Mac Apple silicon and Mac Intel wherever files are distributed directly. Explain how to identify a Mac chip and that coding CLIs are installed separately. |
| Release access | Essential | A repository link requires access to the private release. For local sharing, build from the desired release files. For a public campaign, anonymous visitors must be able to reach all advertised downloads. |
| Trust | Essential | Say that Windows previews are unsigned and Mac previews await notarization. Describe local data and provider requests. Mention manual preview updates. Avoid claims of offline inference or lower model usage. |
| Visual system | Essential | Use warm paper, ink, a single green accent, and the desktop screenshot as the largest visual object. Reserve serif emphasis for headings and monospace for commands. Avoid stock AI imagery and ornamental dashboards. |
| Motion | Appropriate on interaction | Give the tour an interruptible 220 ms transition after image decoding. Give buttons 140 ms press or hover feedback. Use native disclosure state for installation questions. No continuous movement or autoplay. |
| Mobile and access | Essential | At 320 and 375 pixels keep navigation and the primary action reachable. Keyboard users can select both tour states, open the image and operate the installation disclosures. Focus is visible and screenshots have descriptive alternatives. |
| Performance | Essential | Use the existing static site and small WebP captures. Reserve image dimensions, prioritize the initial screenshot and avoid third-party fonts, trackers and animation runtimes. Test a cold mobile load before public deployment. |
| Search and sharing | Appropriate in stages | Provide a product-specific title and description now. Set canonical URL and absolute social-image URL after the deployment hostname is chosen. |
| Pricing, testimonials, benchmarks and logos | Defer | Include these only with a real commercial offer, permission, or reproducible evidence. Tool support can be described by name without implying endorsement. |
| Measurement | Defer until launch | Test whether first-time users can select the correct installer without help. If analytics are later approved, distinguish download clicks from successful installs. |

## Build and release checks

Set WORKBENCH_SITE_VERSION to the intended desktop release before building the local download bundle. For the current preview use 0.2.2. Run the repository site browser test for wide and narrow layouts, keyboard interaction, reduced motion and download destinations. Before public deployment test release access in a signed-out browser and repeat installation from the hosted files. Actual visitors, device testing and measured conversions are separate from local browser verification.
