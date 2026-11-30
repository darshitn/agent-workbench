# Landing page design and QA record

The finished page opens at [dist/landing/index.html](../../dist/landing/index.html). Its source is in `landing/`. From the repository root, `npm ci --prefix landing` installs the isolated site dependencies and `npm run build --prefix landing` builds the distributable folder. With the repository's Electron dependency installed, `npm test --prefix landing` rebuilds the page, prepares the review fixtures, and runs the browser checks.

## Reference and direction

UI UX Pro Max’s local Python generator ran with the query “developer tools IDE,” variance 8, motion 9 and density 3. Its first match paired a documentation landing page with a dark, high-contrast design. A second, targeted landing-pattern search for “interactive product demo” returned **Product Demo + Features**. That match informed the page order. The React and UX searches informed controlled form fields and button alternatives to drag. The amber and graphite treatment comes from the optical-glass artwork and the desktop terminal metaphor.

I selected the instrument-led opening as the design default. [Compare the three working directions](directions.html) after running the review build. The first emphasizes the instrument, the second opens on the interactive workspace, and the third gives the type and artwork separate full-width rows. The picker stays outside the distributed site.

## Skill coverage

| Skill | Application and evidence |
| --- | --- |
| ui-ux-pro-max | Ran the design-system generator and targeted landing, React and accessible gesture searches. Applied the demo-first pattern and keyboard alternatives. |
| imagegen | Generated the original optical-glass terminal sculpture. The build uses two local WebP resolutions, each reused by three complementary layer masks. |
| frontend-design | Designed the opening around a single illustrated object with layer inspection, backed by a functioning software example. |
| design-taste-frontend | Used asymmetric editorial scale, a material focal point, and contrasting dark and paper sections. |
| refined-ui | Kept primary download and secondary demo actions visible together. The project and account remain visible during exploration. |
| impeccable | Loaded project context, documented product and design decisions, ran the detector on built HTML and reviewed mobile and desktop captures independently. Follow-up fixes covered caption overlap, type sizing, state coherence and the mobile layer pointer. |
| apple-design | Layer selection uses depth and spatial continuity. Press and swipe interactions respond directly and allow interruption. |
| emil-design-eng | Reserved expressive motion for inspection. Keyboard project selection updates immediately. |
| ask-emil | Routed entrance choreography, touch tracking, motion audit and final review to their specialized workflows. |
| prototype | Built three functioning layout variants, a keyboard-accessible picker and individual captures. The production choice is a design decision made for this delivery. |
| learn-taste | Recorded the user's project-specific preference for an independently composed page and visible spatial motion. No global preference or change to the shared skills library was inferred. |
| landing-page-design | Connected the opening promise to an operable demo and a platform-specific installation decision. |
| conversion-ux | Routed both opening CTAs, exposed signing status, and retained build-time download information when scripting is off. |
| web-layout-patterns | Sequenced the material opening, CLI compatibility strip, light workspace demo, feature explanation and release panel. |
| saas-dashboard-design | Built Terminal and Usage views around the selected project. Quota has a source and period, with an explicit unavailable state. |
| crud-app-structure | Implemented a disposable, browser-local sample project lifecycle. Browser tests exercise adding, reading, renaming and removing a project. |
| web-form-handling | Added visible labels, duplicate and blank-name checks, inline recovery, cancellation and focus restoration. |
| mobile-first-design | Gave narrow screens a stacked hero, a compact project selector and a caption below the artwork. |
| responsive-web-design | Tested ten viewport widths and 200% text sizing at 320px. Corrected wrapping in the header, layer controls and terminal tools. |
| css-layout | Used grid for page sections and the project rail, flex for controls, and minimum-zero tracks for long content. |
| mobile-native | Added touch hit areas, a viewport that allows zoom and native vertical scrolling during horizontal project gestures. Tested with emulated touch. |
| ui-components | Separated the project editor, workspace, hero layer controls, native disclosures and generated release rows. |
| design-system-implementation | Documented palette, type, spacing and component examples in the [design record](../DESIGN.md) and its machine-readable companion. |
| semantic-html | Used native links, buttons, disclosures, a modal dialog, meter, labeled input, landmarks and status text. |
| react-components | Implemented the interactive workspace as a React island. The rest of the page renders from static HTML. |
| frontend-state-management | Kept projects, selection, view and editor state in the workspace. The editor owns the draft and validation message. |
| tailwind-development | Compiled locally scoped layout utilities through PostCSS. The authored stylesheet controls art direction and motion. |
| pick-ui-library | Selected native dialog and disclosure behavior, with React for state and Sonner for transient feedback. |
| ask-sonner | Mounted one Toaster with one visible notification. Success appears after a sample mutation. Field errors remain beside the input. |
| animation-vocabulary | Used distinct motion techniques for entrance reveals, exploded-view assembly, scroll-linked parallax and path drawing. |
| animate | Implemented masked layer assembly, inspection movement, CTA response and reveal effects with CSS and the Web Animations API. |
| choreograph | Headline lines enter 65 ms apart. The middle slab settles over 650 ms and the lid over 800 ms. The controls and document flow stay stable. |
| ui-motion | Retargeted layer poses and disclosure state on repeated input. Enabled reduced-motion and immediate keyboard paths. |
| gestures | Touch input tracks the finger horizontally. Swipe release switches projects, cancellation returns the content, and buttons offer the same action. |
| find-animation-opportunities | Chose layer inspection, the disclosure route diagram and CTA feedback as useful state changes. Excluded repeated motion on terminal output and quota readings. |
| improve-animations | Independent read-only audit found capped swipe tracking, a detached scope, hidden status text, a stale observer target and overlapping disclosure effects. Corrected and retested the affected flows. |
| remove-animations | Removed the abrupt capped swipe response, overlapping disclosure entrances and unnecessary keyboard transitions. |
| review-animations | Checked interruption, reduced motion, scroll attachment and layer control visibility. The final pass moved compact controls below the image and made the scope offset scale with it. |
| animation-performance | Used compositor transforms for the large moving layers and one small SVG path for the feature diagram. Each layer reuses the same image URL. |
| frontend-accessibility | Exercised Enter, Escape, dialog focus restoration, text enlargement, reduced motion, touch alternatives and download availability without JavaScript. |
| break-ui | An isolated fixture selector covers long multilingual names, zero projects, one project and 100 projects. Tests exercise the same component used in the public build. |
| web-performance | Compared original and optimized artwork in the same local Chromium layout at 4× CPU throttle. Source image size fell from 1,630,231 bytes to 83,616 on desktop and 26,868 on mobile. Single-run local timings varied, especially on mobile. |
| mvp-polish | Verified release links against actual local packages, project editing and recovery, new-page packaging and the neighboring navigation flows. |

## Verification boundaries

[Browser regression suite](check.cjs) · [Fixture preparation](prepare.cjs) · [Desktop capture](../../obj/landing-review/desktop.png) · [Mobile capture](../../obj/landing-review/mobile.png)

The browser suite runs in Electron Chromium with locally served file assets and emulated touch. The three preview packages were present on disk. Public hosting, anonymous hosted downloads, native installation, physical-device feel, Safari and field performance require separate verification. The samples are ephemeral and launching the tour does not start a real CLI.