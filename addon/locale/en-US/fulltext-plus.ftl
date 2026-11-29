## Fulltext Plus (English). Message IDs are shared between locales; keep both files in sync.

## Menus

fulltext-plus-menu-root =
    .label = Fulltext Plus
fulltext-plus-menu-find =
    .label = Find Full Text (Enhanced)
fulltext-plus-menu-replace-official =
    .label = Add Official Version (Add Only)
fulltext-plus-menu-check-metadata =
    .label = Check Citation Metadata…
fulltext-plus-menu-find-collection =
    .label = Find Full Text for This Collection
fulltext-plus-menu-find-collection-recursive =
    .label = Find Full Text for This Collection and All Subcollections
fulltext-plus-menu-check-metadata-collection =
    .label = Check Citation Metadata in This Collection…
fulltext-plus-menu-check-metadata-collection-recursive =
    .label = Check Citation Metadata in This Collection and All Subcollections…
fulltext-plus-menu-folder-collection =
    .label = Attach PDFs from a Folder to This Collection…
fulltext-plus-menu-folder-collection-recursive =
    .label = Attach PDFs from a Folder to This Collection and All Subcollections…
fulltext-plus-menu-folder =
    .label = Attach PDFs from a Folder…
fulltext-plus-menu-show-last =
    .label = Show Last Find-Full-Text Result
fulltext-plus-menu-cancel =
    .label = Cancel Running Tasks
fulltext-plus-menu-settings =
    .label = Settings…

## Undo history

fulltext-plus-undo-metadata = Fulltext Plus: Citation Metadata Fix

## Toasts and messages

fulltext-plus-notify-title = Fulltext Plus
fulltext-plus-notify-find-done = Found and attached { $success } of { $total } items.
fulltext-plus-notify-folder-empty = No PDF files were found in the selected folder.
fulltext-plus-notify-no-last-result = There is no previous find-full-text result to show.
fulltext-plus-notify-nothing-running = No tasks are running.
fulltext-plus-notify-cancelled = Cancelled { $count ->
        [one] 1 running task.
       *[other] { $count } running tasks.
    }
fulltext-plus-notify-error = Something went wrong: { $error }
fulltext-plus-msg-already-has-fulltext = The item already has a full-text attachment; nothing was added.
fulltext-plus-msg-nothing-to-attach = No rejected PDF is available for this item.
fulltext-plus-msg-attached-manually = Attached manually after a title mismatch.
fulltext-plus-msg-suggestions = { $count ->
        [0] No suggestions
        [one] 1 suggestion
       *[other] { $count } suggestions
    }

## Batch window

fulltext-plus-batch-window =
    .title = Fulltext Plus: Find Full Text
fulltext-plus-batch-title-find = Finding full text for { $count } items
fulltext-plus-batch-title-replace = Adding official versions for { $count } items
fulltext-plus-batch-live-running = { $finished } of { $total } finished · { $running } running · { $queued } queued
fulltext-plus-batch-live-cancelled = Cancelled · { $finished } of { $total } finished before the cancellation
fulltext-plus-batch-live-done = Finished · { $finished } of { $total }
fulltext-plus-batch-filter-label = Show:
fulltext-plus-batch-all = All
fulltext-plus-batch-col-title = Item
fulltext-plus-batch-col-status = Status
fulltext-plus-batch-col-source = Source / host
fulltext-plus-batch-col-score = Title match
fulltext-plus-batch-col-time = Time
fulltext-plus-batch-retry = Retry Timed-Out and Failed
fulltext-plus-batch-open-landing = Open Landing Page
fulltext-plus-batch-attach-anyway = Attach Anyway…
fulltext-plus-batch-copy-tsv = Copy List (TSV)
fulltext-plus-batch-confirm-attach = The first page of this PDF does not match the item's title. Attach it anyway? The file may belong to a different work.
fulltext-plus-batch-detail-message = Note
fulltext-plus-batch-detail-links = Links for manual download
fulltext-plus-batch-detail-attempts = Attempts
fulltext-plus-batch-detail-no-attempts = No candidate was tried for this item.

fulltext-plus-status-queued = Queued
fulltext-plus-status-running = Running
fulltext-plus-status-success = Attached
fulltext-plus-status-checked = Done
fulltext-plus-status-none = Not available
fulltext-plus-status-timeout = Timed out
fulltext-plus-status-needs-manual = Needs manual download
fulltext-plus-status-mismatch = Title mismatch
fulltext-plus-status-failed = Failed
fulltext-plus-status-skipped = Skipped
fulltext-plus-status-cancelled = Cancelled

fulltext-plus-outcome-accepted = Accepted
fulltext-plus-outcome-not-pdf = Not a PDF
fulltext-plus-outcome-no-pdf-on-page = No PDF link on page
fulltext-plus-outcome-challenge = Bot check
fulltext-plus-outcome-title-mismatch = Title mismatch
fulltext-plus-outcome-title-uncertain = Title uncertain
fulltext-plus-outcome-validation-failed = Could not validate
fulltext-plus-outcome-timeout = Timed out
fulltext-plus-outcome-http-error = HTTP error
fulltext-plus-outcome-network-error = Network error
fulltext-plus-outcome-too-large = File too large
fulltext-plus-outcome-duplicate = Duplicate address
fulltext-plus-outcome-cancelled = Cancelled

## Sources (also used in the settings pane)

fulltext-plus-source-acl = ACL Anthology (by ID)
fulltext-plus-source-arxiv = arXiv
fulltext-plus-source-native-doi = Zotero: DOI page
fulltext-plus-source-doi-landing = DOI landing page (PDF link)
fulltext-plus-source-native-url = Zotero: URL field
fulltext-plus-source-openalex = OpenAlex
fulltext-plus-source-unpaywall = Unpaywall
fulltext-plus-source-native-oa = Zotero: open-access service
fulltext-plus-source-native-custom = Zotero: custom resolvers
fulltext-plus-source-acl-title = ACL Anthology (by title)
fulltext-plus-pref-drag-handle = Drag to reorder (or focus and press Alt+Up/Down)
fulltext-plus-source-desc-acl = Takes the official PDF when the item has an ACL DOI (10.18653) or an aclanthology.org link.
fulltext-plus-source-desc-arxiv = Takes the PDF from arxiv.org when the item has an arXiv ID; for published papers it ranks below the official version.
fulltext-plus-source-desc-native-doi = Built into Zotero: opens the publisher page the DOI points to and looks for a PDF with translators.
fulltext-plus-source-desc-doi-landing = Reads PDF links such as citation_pdf_url from the DOI landing page.
fulltext-plus-source-desc-native-url = Built into Zotero: opens the page in the item’s URL field and looks for a PDF.
fulltext-plus-source-desc-openalex = Asks OpenAlex for open-access copies, including institutional repositories.
fulltext-plus-source-desc-unpaywall = Asks Unpaywall for open-access copies; needs the contact email below.
fulltext-plus-source-desc-native-oa = Built into Zotero: Zotero’s open-access lookup service.
fulltext-plus-source-desc-native-custom = Built into Zotero: custom resolvers you set in extensions.zotero.findPDFs.resolvers.
fulltext-plus-source-desc-acl-title = Searches the ACL Anthology by title when there is no ACL ID.
fulltext-plus-source-page-meta = Page metadata
fulltext-plus-source-page-translator = Zotero translator

## Citation metadata review window

fulltext-plus-review-window =
    .title = Fulltext Plus: Review Citation Metadata
fulltext-plus-review-heading = Suggested citation metadata fixes
fulltext-plus-review-summary = { $total } suggestions, { $actionable } can be applied automatically, { $selected } selected. Nothing changes until you press Apply.
fulltext-plus-review-col-severity = Severity
fulltext-plus-review-col-summary = Suggestion
fulltext-plus-review-col-confidence = Confidence
fulltext-plus-review-severity-error = Error
fulltext-plus-review-severity-warning = Warning
fulltext-plus-review-severity-info = Note
fulltext-plus-review-select-defaults = Select Recommended
fulltext-plus-review-select-none = Clear Selection
fulltext-plus-review-apply = Apply Selected
fulltext-plus-review-close = Close
fulltext-plus-review-report-only = This finding is reported only; there is no automatic fix.
fulltext-plus-review-no-diff = No field changes.
fulltext-plus-review-diff-field = Field
fulltext-plus-review-diff-current = Current
fulltext-plus-review-diff-suggested = Suggested
fulltext-plus-review-diff-type = Item type
fulltext-plus-review-diff-extra = Extra (appended)
fulltext-plus-review-evidence = Evidence
fulltext-plus-review-reveal-tip = Click to show this item in the main Zotero window
fulltext-plus-review-copy = Copy Details
fulltext-plus-review-state-partial = partly applied
fulltext-plus-review-state-skipped = skipped (conflict)
fulltext-plus-review-read-only-library = Read-only group library: the citation metadata cannot be changed.
fulltext-plus-review-read-only-tag = read-only library
fulltext-plus-review-conflict-tip = Not applied: { $field } was kept as "{ $keptValue }" from the suggestion "{ $kept }" instead of "{ $droppedValue }".
fulltext-plus-review-conflict-tip-invalid = Not applied: { $field } does not exist on the resulting item type, so "{ $droppedValue }" was not written.
fulltext-plus-review-result = Applied to { $ok } items; { $failed } items skipped or failed. Use Undo in Zotero to revert a change.
fulltext-plus-review-net-ask-title = Check online, or offline only?
fulltext-plus-review-net-ask-desc = An online check sends the following to public services. Nothing has been sent yet.
fulltext-plus-review-net-crossref = Crossref: title and last name of the first author
fulltext-plus-review-net-openalex = OpenAlex: title
fulltext-plus-review-net-doi = doi.org: DOI
fulltext-plus-review-net-arxiv = arXiv: arXiv ID
fulltext-plus-review-net-contact = A contact e-mail from the settings goes to Crossref, and to OpenAlex when no OpenAlex API key is entered. An offline check sends nothing.
fulltext-plus-review-net-online = Check online
fulltext-plus-review-net-offline = Check offline only
fulltext-plus-review-net-remember = Remember my choice
fulltext-plus-review-net-mode-online = This check is online.
fulltext-plus-review-net-mode-offline = This check is offline only.
fulltext-plus-review-net-change = Ask me each time
fulltext-plus-review-net-will-ask = Next time this window asks first. You can also change this in the Fulltext Plus settings.

## Folder match window

fulltext-plus-folder-pick-title = Choose the folder that contains the PDFs
fulltext-plus-folder-window =
    .title = Fulltext Plus: Attach PDFs from Folder
fulltext-plus-folder-heading = Match PDF files to items
fulltext-plus-folder-summary = { $files } files in { $folder } · { $selected } selected. Files are copied into Zotero; the originals stay untouched.
fulltext-plus-folder-col-file = File
fulltext-plus-folder-col-status = Status
fulltext-plus-folder-col-item = Item / pages
fulltext-plus-folder-col-score = Score
fulltext-plus-folder-col-method = Method
fulltext-plus-folder-select-matched = Select Confident Matches
fulltext-plus-folder-select-none = Clear Selection
fulltext-plus-folder-attach = Attach Selected
fulltext-plus-folder-close = Close
fulltext-plus-folder-no-item = (no item)
fulltext-plus-folder-read-only-tag = read-only library
fulltext-plus-folder-pages-to = to
fulltext-plus-folder-volume-pages = Proceedings volume, { $pages } pages: one entry per paper
fulltext-plus-fstatus-matched = Matched
fulltext-plus-fstatus-ambiguous = Ambiguous
fulltext-plus-fstatus-unmatched = No match
fulltext-plus-fstatus-item-has-pdf = Item already has a PDF
fulltext-plus-fstatus-volume = Whole volume
fulltext-plus-method-doi-in-text = DOI on first page
fulltext-plus-method-arxiv-in-text = arXiv ID on first page
fulltext-plus-method-first-page-title = Title on first page
fulltext-plus-method-pdf-metadata-title = PDF metadata title
fulltext-plus-method-filename = File name
fulltext-plus-vmethod-pages-field = Pages field
fulltext-plus-vmethod-next-title = Before next paper
fulltext-plus-vmethod-printed-page-numbers = Printed page numbers
fulltext-plus-vmethod-fixed-cap = Page limit (check range)

## Settings pane

fulltext-plus-pref-sources-title = Sources
fulltext-plus-pref-sources-desc = Tick the sources to use and order them with the arrows: sources higher in the list win when candidates are otherwise equal. Official publisher versions are always preferred.
fulltext-plus-pref-sources-reset =
    .label = Restore Default Order
fulltext-plus-pref-native-note = The "Zotero:" sources reuse Zotero's own resolvers, including those you configured in extensions.zotero.findPDFs.resolvers. This plugin only reads them.
fulltext-plus-pref-use-translators =
    .label = Use Zotero translators to find PDF links on landing pages
fulltext-plus-pref-limits-title = Concurrency and timeouts
fulltext-plus-pref-max-items = Items processed at once
fulltext-plus-pref-max-requests = Requests in flight (all hosts)
fulltext-plus-pref-per-host = Requests in flight per host
fulltext-plus-pref-request-timeout = Request timeout (ms)
fulltext-plus-pref-download-timeout = PDF download timeout (ms)
fulltext-plus-pref-item-timeout = Time limit per item (ms)
fulltext-plus-pref-host-rules-reset =
    .label = Restore Default Rates
fulltext-plus-pref-validation-title = PDF validation
fulltext-plus-pref-title-accept = Accept at title match (%)
fulltext-plus-pref-title-reject = Reject below title match (%)
fulltext-plus-pref-max-candidates = Candidates tried per item
fulltext-plus-pref-max-pdf = Largest PDF accepted (MB)
fulltext-plus-pref-attachment-title = Title of new attachments
fulltext-plus-pref-allow-unverified =
    .label = Attach PDFs whose text cannot be read (no title check)
fulltext-plus-pref-contact-title = Contact details
fulltext-plus-pref-contact-desc = Your contact e-mail is sent only to these services: Unpaywall (required; Unpaywall is unavailable without it), Crossref (to use its polite pool) and OpenAlex (only when no OpenAlex API key is entered; with a key, only the key is sent). Crossref and OpenAlex get it in the User-Agent header. Unpaywall accepts it only inside the request address. Nothing is sent until you enter an address. If you switch on Zotero's debug output, the log then holds the Unpaywall request address with your e-mail, the titles that were searched for and the download addresses. Delete these lines before you share a debug log.
fulltext-plus-pref-contact-email = Contact e-mail
fulltext-plus-pref-unpaywall-missing = Unpaywall is switched off until a contact e-mail is entered.
fulltext-plus-pref-unpaywall-ready = Unpaywall is available.
fulltext-plus-pref-openalex-key = OpenAlex API key (optional)
fulltext-plus-pref-contact-local-only = These values are stored only in this computer's Zotero preferences. The e-mail is sent only to the services listed above, and the OpenAlex API key only to OpenAlex. Zotero's own debug output shows request addresses, so it can contain the e-mail (Unpaywall), search titles and download addresses. Delete them before you share a debug log.
fulltext-plus-pref-metadata-title = Citation metadata checks
fulltext-plus-pref-network-mode = When a check starts
fulltext-plus-pref-network-mode-ask = Ask me first
fulltext-plus-pref-network-mode-online = Check online
fulltext-plus-pref-network-mode-offline = Check offline only
fulltext-plus-pref-network-desc = An online check sends these to public services: Crossref gets the title and the last name of the first author, OpenAlex gets the title, doi.org gets the DOI, arXiv gets the arXiv ID. An offline check sends nothing.
fulltext-plus-pref-rules-desc = Checks that run. Offline checks work without a network connection.
fulltext-plus-pref-folder-title = Folder matching
fulltext-plus-pref-folder-recursive =
    .label = Include subfolders
fulltext-plus-pref-volume-pages = Treat PDFs of at least this many pages as possible proceedings volumes
fulltext-plus-pref-debug-title = Diagnostics
fulltext-plus-pref-debug-log =
    .label = Write detailed log lines to Zotero's debug output (web addresses are cut down to the host name)
fulltext-plus-pref-debug-note = Fulltext Plus logs only the purpose, host name and status of each request. Zotero's own debug output still lists full request addresses. Delete e-mail addresses, titles and download addresses before you share a debug log.

fulltext-plus-rule-doi-format = Malformed DOI field
fulltext-plus-rule-missing-doi = Missing DOI
fulltext-plus-rule-doi-mismatch = DOI belongs to a different work
fulltext-plus-rule-arxiv-preprint = arXiv paper stored as the wrong type
fulltext-plus-rule-proceedings-as-journal = Conference paper stored as journal article
fulltext-plus-rule-lrec-as-journal = LREC paper filed under the journal
fulltext-plus-rule-working-notes = Working notes (CEUR-WS, CLEF)
fulltext-plus-rule-acl-published = Published ACL paper stored as document or preprint
fulltext-plus-rule-dataset = Dataset stored as document
fulltext-plus-rule-webpage = Model card or documentation page
fulltext-plus-rule-thesis = Thesis stored as document
fulltext-plus-rule-missing-venue = Missing proceedings or journal title
fulltext-plus-rule-published-version = Preprint with a published version

## Result messages produced by the core (MESSAGE_ID in src/core/types.mjs)

fulltext-plus-core-status-success = A PDF was found and passed validation.
fulltext-plus-core-status-none = No usable PDF was found.
fulltext-plus-core-status-timeout = The search timed out.
fulltext-plus-core-status-needs-manual = A bot check was encountered; please download manually.
fulltext-plus-core-status-mismatch = The PDF that was found does not match the item's title.
fulltext-plus-core-status-failed = A request or the validation failed.
fulltext-plus-core-status-cancelled = Cancelled.
fulltext-plus-core-skip-not-regular = Not a regular item; skipped.
fulltext-plus-core-skip-has-official = An official version is already attached.
fulltext-plus-core-skip-has-pdf = The item already has a PDF.
fulltext-plus-core-skip-read-only-library = { $state ->
        [files-read-only] This group library does not allow adding or changing files, so no PDF can be attached.
       *[read-only] Read-only group library: you do not have permission to change this group library, so no PDF can be attached.
    }
fulltext-plus-core-pdf-too-small = The file is too small to be a valid PDF.
fulltext-plus-core-not-pdf = Not a PDF (content type: { $contentType }).
fulltext-plus-core-imported-unverified = Attached without validation because PDF validation is unavailable.
fulltext-plus-core-scanned-no-text = No text could be extracted (possibly a scan), so the title cannot be checked.
fulltext-plus-core-import-failed = The PDF was found but could not be attached: { $error }

## Embedded progress panel (shared by the three windows)

fulltext-plus-progress-cancel = Cancel
fulltext-plus-phase-evidence = Querying evidence { $done }/{ $total }
fulltext-plus-phase-evidence-followup = Querying follow-up evidence { $done }/{ $total }
fulltext-plus-phase-evaluating = Evaluating the checks…
fulltext-plus-phase-reading = Reading PDF { $done }/{ $total }
fulltext-plus-phase-attaching = Attaching { $done }/{ $total }
fulltext-plus-summary-metadata = Checked { $items } items: { $count } suggestions.
fulltext-plus-summary-metadata-cancelled = Cancelled after { $done } of { $total } queries. { $count } suggestions from the evidence gathered so far are shown below.
fulltext-plus-summary-folder-read = Read { $files } PDF files ({ $failed } could not be read).
fulltext-plus-summary-folder-read-cancelled = Cancelled after reading { $done } of { $total } files. The files read so far are matched below.
fulltext-plus-summary-folder-attach = Attached { $ok }, { $failed } failed.
fulltext-plus-summary-folder-attach-cancelled = Cancelled: attached { $ok }, { $failed } failed, { $remaining } not attached.

## Manual downloads

fulltext-plus-menu-manual-queue =
    .label = Manual Download Queue…
fulltext-plus-tab-results = Results
fulltext-plus-tab-manual = Manual downloads
fulltext-plus-manual-title = Fulltext Plus: Manual Downloads
fulltext-plus-manual-heading = Items that need a manual download
fulltext-plus-manual-intro = Open the landing page, download the PDF in your browser, and it is attached automatically when it appears in the download folder. You can also drop a PDF onto a row. Nothing is clicked or downloaded for you.
fulltext-plus-manual-empty = No items are waiting for a manual download.
fulltext-plus-manual-col-item = Item
fulltext-plus-manual-col-landing = Landing page
fulltext-plus-manual-col-status = Status
fulltext-plus-manual-col-actions = Actions
fulltext-plus-manual-open-next = Open Next { $n }
fulltext-plus-manual-watching = Watching { $dir } ({ $mode ->
        [ask] asking before attaching
       *[other] attaching confident matches automatically
    }). Last check: { $time }. { $seen } PDF files seen, { $candidates } candidates.
fulltext-plus-manual-starting = Starting to watch the download folder…
fulltext-plus-manual-idle = Not watching: nothing is waiting.
fulltext-plus-manual-no-landing = no link
fulltext-plus-manual-status-waiting = Waiting
fulltext-plus-manual-status-attached = Attached
fulltext-plus-manual-status-pending = To confirm
fulltext-plus-manual-status-skipped = Skipped
fulltext-plus-manual-status-read-only = Read-only library
fulltext-plus-manual-remove = Remove
fulltext-plus-manual-open = Open
fulltext-plus-manual-skip = Mark as Done / Skip
fulltext-plus-manual-restore = Put Back
fulltext-plus-manual-confirm = Attach
fulltext-plus-manual-reject = Not This One
fulltext-plus-manual-unclaimed-title = Unclaimed files
fulltext-plus-manual-assign = Assign to Item
fulltext-plus-manual-dismiss = Dismiss
fulltext-plus-manual-confirm-title = Fulltext Plus: attach PDF
fulltext-plus-manual-confirm-mismatch = The first page of this PDF does not match the item's title (match { $score }%). Attach it anyway?
fulltext-plus-manual-confirm-unverifiable = The text of this PDF cannot be read (possibly a scan), so it cannot be checked against the item. Attach it anyway?
fulltext-plus-manual-not-pdf = That is not a PDF file.
fulltext-plus-manual-error = The file could not be attached: { $error }
fulltext-plus-manual-no-match = No waiting item matches this file.
fulltext-plus-manual-too-large = The file is too large to check.
fulltext-plus-pref-manual-title = Manual downloads
fulltext-plus-pref-manual-desc = For items that need a manual download, the plugin can pick up the PDF you download in your browser from a folder. The folder is only read: files are copied into Zotero, never moved, renamed or deleted.
fulltext-plus-pref-manual-dir = Download folder
fulltext-plus-pref-manual-browse =
    .label = Choose…
fulltext-plus-pref-manual-browse-title = Choose your browser's download folder
fulltext-plus-pref-manual-dir-note = Leave empty to use the Downloads folder in your home directory.
fulltext-plus-pref-manual-mode = New PDFs
fulltext-plus-pref-manual-mode-auto = Attach automatically when the match is confident
fulltext-plus-pref-manual-mode-ask = Always ask first
fulltext-plus-pref-manual-poll = Check the folder every (ms)
fulltext-plus-pref-manual-batch = Pages opened by "Open Next"

## Request rates (per source and other interfaces)

fulltext-plus-pref-rate-concurrent = Concurrent requests
fulltext-plus-pref-rate-interval = Min. interval (s)
fulltext-plus-pref-rate-global = Uses the global setting (requests per host above).
fulltext-plus-pref-rate-shared-acl = Shared with ACL Anthology.
fulltext-plus-pref-rate-arxiv-note = Also applies to export.arxiv.org (the arXiv API), which always keeps at least 3 s between requests.
fulltext-plus-pref-rate-host = Host
fulltext-plus-pref-rate-delete = Delete
fulltext-plus-pref-rate-add = Add Host
fulltext-plus-pref-rate-invalid-concurrent = Enter a whole number from { $min } to { $max }.
fulltext-plus-pref-rate-invalid-interval = Enter seconds from { $min } to { $max } (for example 0.5).
fulltext-plus-pref-rate-invalid-host = Enter a host name such as api.example.org (no https:// and no path).
fulltext-plus-pref-rate-host-managed = This host belongs to a source above; change its rate there.
fulltext-plus-pref-rate-host-exists = This host is already in the list.
fulltext-plus-pref-other-hosts-title = Other interfaces
fulltext-plus-pref-other-hosts-desc = Hosts that belong to no source above: Crossref, DBLP and any host you add. Values outside the allowed range are not saved.
fulltext-plus-pref-rate-advanced = Advanced (JSON, read-only)
fulltext-plus-manual-scan = Scan Download Folder
fulltext-plus-manual-scan-summary = Scanned { $n } PDFs from the last { $days } days: { $attached } attached, { $pending } to confirm, { $unclaimed } unclaimed.
fulltext-plus-manual-error-permission = Cannot read { $dir }: permission denied. On macOS open System Settings → Privacy & Security → Files and Folders and allow Zotero to access it.
fulltext-plus-manual-error-missing = Cannot read { $dir }: the folder does not exist. Choose your browser's download folder in the plugin settings.
fulltext-plus-manual-error-unreadable = Cannot read { $dir }: { $error }
fulltext-plus-pref-manual-scan-days = "Scan Download Folder" covers the last (days)
