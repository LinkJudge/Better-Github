const { version } = chrome.runtime.getManifest();
document.getElementById('version').textContent = `v${version}`;
