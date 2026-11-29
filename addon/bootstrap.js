/* Fulltext Plus: Zotero 10 bootstrap. No overlays, no JSM, no static chrome registration file.
 * The chrome package name carries a per-build suffix so that a reinstall or upgrade loads fresh
 * ES modules without restarting Zotero (ES modules stay cached for the life of the process). */

var chromeHandle = null;
var FulltextPlus = null;
var currentRootURI = null;

const BUILD_ID = "__BUILD_ID__";
const CHROME_PACKAGE = "ftplus" + BUILD_ID;
const MAIN_MODULE_URL = "chrome://" + CHROME_PACKAGE + "/content/src/zotero/main.mjs";

function log(msg) {
	Zotero.debug("Fulltext Plus: " + msg);
}

function install() {
	log("install");
}

async function startup({ id, version, rootURI }, reason) {
	log("startup " + version + " (build " + BUILD_ID + ")");
	currentRootURI = rootURI;

	var aomStartup = Cc["@mozilla.org/addons/addon-manager-startup;1"]
		.getService(Ci.amIAddonManagerStartup);
	var manifestURI = Services.io.newURI(rootURI + "manifest.json");
	chromeHandle = aomStartup.registerChrome(manifestURI, [
		["content", CHROME_PACKAGE, "content/"],
	]);

	var mod = ChromeUtils.importESModule(MAIN_MODULE_URL);
	FulltextPlus = mod.FulltextPlus;
	await FulltextPlus.startup({
		id,
		version,
		rootURI,
		buildId: BUILD_ID,
		clock: {
			now: () => Date.now(),
			setTimeout: (fn, ms) => setTimeout(fn, ms),
			clearTimeout: (handle) => clearTimeout(handle),
		},
	});

	// Windows that were already open when the plugin was enabled
	for (let win of Zotero.getMainWindows()) {
		onMainWindowLoad({ window: win });
	}
}

function onMainWindowLoad({ window }) {
	try {
		FulltextPlus?.onMainWindowLoad({ window });
	}
	catch (e) {
		Zotero.logError(e);
	}
}

function onMainWindowUnload({ window }) {
	try {
		FulltextPlus?.onMainWindowUnload({ window });
	}
	catch (e) {
		Zotero.logError(e);
	}
}

async function shutdown({ id, version, rootURI }, reason) {
	log("shutdown");
	// Nothing to clean up when the whole application is closing
	if (reason === APP_SHUTDOWN) {
		return;
	}
	try {
		if (FulltextPlus) {
			await FulltextPlus.shutdown();
		}
	}
	catch (e) {
		Zotero.logError(e);
	}
	FulltextPlus = null;
	if (chromeHandle) {
		chromeHandle.destruct();
		chromeHandle = null;
	}
}

function uninstall() {
	log("uninstall");
}
