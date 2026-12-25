'use strict';

const CHROME_EXT_COMPAT = 14;

// Chrome (packed) and Safari do not fire alarms more often than every 30s.
const POLL_INTERVAL_MIN = 30;
const POLL_INTERVAL_MAX = 240;
const POLL_INTERVAL_DEFAULT = 30;

function clampPollInterval(value) {
	const n = parseInt(value) || POLL_INTERVAL_DEFAULT;
	return Math.max(POLL_INTERVAL_MIN, Math.min(POLL_INTERVAL_MAX, n));
}

const STATES = {
	ACTIVE: 'active',
	STOPPED: 'stopped',
	PAUSED: 'paused',
	UNKNOWN: 'unknown',
};

const ICON_PATHS = {};
for (const state of Object.values(STATES)) {
	ICON_PATHS[state] = {
		16: 'icons/icon-' + state + '-16.png',
		32: 'icons/icon-' + state + '-32.png',
		48: 'icons/icon-' + state + '-48.png',
		128: 'icons/icon-' + state + '-128.png',
	};
}

function resolveState(status, pauseEndTime) {
	if (pauseEndTime && Date.now() < pauseEndTime) {
		return STATES.PAUSED;
	}
	if (!status) {
		return STATES.UNKNOWN;
	}
	switch (status.status) {
		case 'statusSuccess':
			return STATES.ACTIVE;
		case 'statusStopped':
		case 'statusFail':
			return STATES.STOPPED;
		case 'statusStarting':
		case 'statusRestarting':
		case 'statusDownloading':
		case 'statusProcessing':
			return STATES.UNKNOWN;
		default:
			return STATES.UNKNOWN;
	}
}

async function setTabIcon(tabId, state) {
	try {
		await chrome.action.setIcon({ tabId: tabId, path: ICON_PATHS[state] });
	} catch (e) {
		// Tab may have closed in the meantime
	}
}

async function updateIcon(state) {
	try {
		await chrome.action.setIcon({ path: ICON_PATHS[state] });
	} catch (e) {
		// Icon update can fail if extension context is invalidated
		console.warn('setIcon failed:', e);
	}
	// Safari can show the manifest default (unknown) icon on a tab instead
	// of the global one, e.g. after the toolbar button is clicked or a tab
	// is closed; so set the icon on every open tab as well.
	try {
		const tabs = await chrome.tabs.query({});
		await Promise.all(tabs.map((tab) => setTabIcon(tab.id, state)));
	} catch (e) {
		console.warn('per-tab setIcon failed:', e);
	}
}

async function updateBadge(status, state) {
	try {
		if (state === STATES.PAUSED) {
			await chrome.action.setBadgeText({ text: '' });
		} else if (status && status.entries) {
			const text = status.entries >= 1000
				? Math.floor(status.entries / 1000) + 'k'
				: String(status.entries);
			await chrome.action.setBadgeText({ text: text });
			await chrome.action.setBadgeBackgroundColor({ color: '#666' });
		} else {
			await chrome.action.setBadgeText({ text: '' });
		}
	} catch (e) {
		// Badge update can fail if extension context is invalidated
	}
}

async function getConfig() {
	const result = await chrome.storage.local.get({
		routerUrl: '',
		username: 'adblock-fast-api',
		password: '',
		pollInterval: POLL_INTERVAL_DEFAULT,
	});
	result.pollInterval = clampPollInterval(result.pollInterval);
	return result;
}

async function saveConfig(config) {
	await chrome.storage.local.set(config);
}

async function getSessionState() {
	const result = await chrome.storage.session.get({
		sessionId: null,
		lastStatus: null,
		pauseEndTime: null,
		lastPoll: 0,
		lastError: null,
	});
	return result;
}

async function saveSessionState(state) {
	await chrome.storage.session.set(state);
}

function formatPauseTimeout(seconds) {
	const s = parseInt(seconds) || 20;
	if (s < 60) return s + 's';
	const m = Math.floor(s / 60);
	const rem = s % 60;
	if (rem === 0) return m + 'm';
	return m + 'm ' + rem + 's';
}

function checkCompat(status) {
	if (!status) return null;
	const pkg = status.packageCompat;
	const rpcd = status.rpcdCompat;
	if (pkg != null && pkg > CHROME_EXT_COMPAT) {
		return 'Extension outdated (compat ' + CHROME_EXT_COMPAT + ', router package ' + pkg + '). Update the Chrome extension.';
	}
	if (rpcd != null && rpcd > CHROME_EXT_COMPAT) {
		return 'Extension outdated (compat ' + CHROME_EXT_COMPAT + ', router RPC ' + rpcd + '). Update the Chrome extension.';
	}
	if (pkg != null && pkg < CHROME_EXT_COMPAT) {
		return 'Router package outdated (compat ' + pkg + ', extension ' + CHROME_EXT_COMPAT + '). Update adblock-fast on the router.';
	}
	if (rpcd != null && rpcd < CHROME_EXT_COMPAT) {
		return 'Router RPC outdated (compat ' + rpcd + ', extension ' + CHROME_EXT_COMPAT + '). Update luci-app-adblock-fast on the router.';
	}
	return null;
}

function hostPermissionOrigin(routerUrl) {
	try {
		const u = new URL(routerUrl);
		return u.origin + '/ubus';
	} catch (e) {
		return null;
	}
}

async function requestHostPermission(routerUrl) {
	const origin = hostPermissionOrigin(routerUrl);
	if (!origin) return false;
	return chrome.permissions.request({ origins: [origin] });
}

async function hasHostPermission(routerUrl) {
	const origin = hostPermissionOrigin(routerUrl);
	if (!origin) return false;
	return chrome.permissions.contains({ origins: [origin] });
}

export {
	CHROME_EXT_COMPAT,
	clampPollInterval,
	STATES,
	ICON_PATHS,
	resolveState,
	updateIcon,
	setTabIcon,
	updateBadge,
	getConfig,
	saveConfig,
	getSessionState,
	saveSessionState,
	checkCompat,
	formatPauseTimeout,
	requestHostPermission,
	hasHostPermission,
};
