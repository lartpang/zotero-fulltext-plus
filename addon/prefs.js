// Default preferences for Fulltext Plus. Must stay identical to PREF_DEFAULTS in src/core/types.mjs
// (checked by test/unit/addon/prefs.test.mjs). Zotero loads this file from the plugin root.
pref("extensions.fulltext-plus.sourcesJSON", "[{\"id\":\"acl\",\"enabled\":true,\"priority\":10},{\"id\":\"arxiv\",\"enabled\":true,\"priority\":20},{\"id\":\"native-doi\",\"enabled\":true,\"priority\":30},{\"id\":\"doi-landing\",\"enabled\":true,\"priority\":35},{\"id\":\"native-url\",\"enabled\":true,\"priority\":40},{\"id\":\"openalex\",\"enabled\":true,\"priority\":50},{\"id\":\"unpaywall\",\"enabled\":true,\"priority\":60},{\"id\":\"native-oa\",\"enabled\":true,\"priority\":70},{\"id\":\"native-custom\",\"enabled\":true,\"priority\":80},{\"id\":\"acl-title\",\"enabled\":true,\"priority\":90}]");
pref("extensions.fulltext-plus.useNativeTranslators", true);
pref("extensions.fulltext-plus.maxConcurrentItems", 6);
pref("extensions.fulltext-plus.maxConcurrentRequests", 12);
pref("extensions.fulltext-plus.perHostMaxConcurrent", 2);
pref("extensions.fulltext-plus.hostRulesJSON", "{\"arxiv.org\":{\"maxConcurrent\":1,\"minIntervalMs\":1000},\"export.arxiv.org\":{\"maxConcurrent\":1,\"minIntervalMs\":3000},\"api.crossref.org\":{\"maxConcurrent\":3,\"minIntervalMs\":0},\"api.openalex.org\":{\"maxConcurrent\":3,\"minIntervalMs\":0},\"api.unpaywall.org\":{\"maxConcurrent\":2,\"minIntervalMs\":0},\"dblp.org\":{\"maxConcurrent\":1,\"minIntervalMs\":1000}}");
pref("extensions.fulltext-plus.requestTimeoutMs", 20000);
pref("extensions.fulltext-plus.downloadTimeoutMs", 90000);
pref("extensions.fulltext-plus.itemTimeoutMs", 180000);
pref("extensions.fulltext-plus.maxCandidatesPerItem", 8);
pref("extensions.fulltext-plus.maxPdfMB", 150);
pref("extensions.fulltext-plus.titleAcceptPercent", 85);
pref("extensions.fulltext-plus.titleRejectPercent", 60);
pref("extensions.fulltext-plus.allowUnverifiedImport", false);
pref("extensions.fulltext-plus.attachmentTitle", "Full Text PDF");
pref("extensions.fulltext-plus.contactEmail", "");
pref("extensions.fulltext-plus.openalexApiKey", "");
pref("extensions.fulltext-plus.metadata.onlineLookup", true);
pref("extensions.fulltext-plus.metadata.disabledRulesJSON", "[]");
pref("extensions.fulltext-plus.folder.lastDir", "");
pref("extensions.fulltext-plus.folder.recursive", false);
pref("extensions.fulltext-plus.folder.volumeMinPages", 40);
pref("extensions.fulltext-plus.debugLog", false);
// Manual-download helper (part of PREF_DEFAULTS in src/core/types.mjs)
pref("extensions.fulltext-plus.manual.downloadDir", "");
pref("extensions.fulltext-plus.manual.claimMode", "auto");
pref("extensions.fulltext-plus.manual.pollIntervalMs", 2000);
pref("extensions.fulltext-plus.manual.openBatchSize", 5);
pref("extensions.fulltext-plus.manual.queueJSON", "[]");
pref("extensions.fulltext-plus.manual.scanDays", 14);
