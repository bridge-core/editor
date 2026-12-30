import { tauriBuild } from '@/libs/tauri/Tauri'
import { openUrl as openExternal } from '@tauri-apps/plugin-opener'

/**
 * Opens a url in a new tab
 * @param url A string of the url to open
 */
export function openUrl(url: string) {
	if (tauriBuild) {
		openExternal(url)

		return
	}

	window.open(url)
}
