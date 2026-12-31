import { exists, mkdir, readDir, readFile, readTextFile, remove, writeFile } from '@tauri-apps/plugin-fs'
import { BaseEntry, BaseFileSystem, StreamableLike } from './BaseFileSystem'
import { dirname, join, resolve } from 'pathe'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import * as JSONC from 'jsonc-parser'
import { Settings } from '@/libs/settings/Settings'

export class TauriFileSystem extends BaseFileSystem {
	public basePath: string | null = null

	private textEncoder = new TextEncoder()

	public setBasePath(newPath: string) {
		this.basePath = newPath
	}

	public startFileWatching() {
		listen('watch_event', (event) => {
			if (this.basePath === null) throw new Error('Base path not set!')

			const paths = (event.payload as string[]).map((path) => resolve('/', path.substring(this.basePath!.length)))

			for (const path of paths) {
				if (this.watchPathsToIgnore.find((watchPath) => path.startsWith(watchPath)) !== undefined) continue

				this.pathUpdated.dispatch(path)
			}
		})
	}

	public async readFile(path: string): Promise<ArrayBuffer> {
		if (this.basePath === null) throw new Error('Base path not set!')

		try {
			//@ts-ignore
			return (await readFile(join(this.basePath, path))).buffer
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read "${path}"`)

			throw error
		}
	}

	public async readFileText(path: string): Promise<string> {
		if (this.basePath === null) throw new Error('Base path not set!')

		try {
			return await readTextFile(join(this.basePath, path))
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read "${path}"`)

			throw error
		}
	}

	public async readFileDataUrl(path: string): Promise<string> {
		if (this.basePath === null) throw new Error('Base path not set!')

		try {
			const content = await readFile(join(this.basePath, path))

			const reader = new FileReader()

			return new Promise((resolve) => {
				reader.onload = () => {
					resolve(reader.result as string)
				}

				//@ts-ignore
				reader.readAsDataURL(new Blob([content.buffer]))
			})
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read "${path}"`)

			throw error
		}
	}

	public async readFileJson(path: string): Promise<any> {
		if (this.basePath === null) throw new Error('Base path not set!')

		try {
			const content = await readTextFile(join(this.basePath, path))

			return JSONC.parse(content)
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read "${path}"`)

			throw error
		}
	}

	public async writeFile(path: string, content: FileSystemWriteChunkType) {
		if (this.basePath === null) throw new Error('Base path not set!')

		let writeableContent: ArrayBuffer | null = null

		if (typeof content === 'string') {
			//@ts-ignore
			writeableContent = this.textEncoder.encode(content)
		}

		if (content instanceof ArrayBuffer) {
			//@ts-ignore
			writeableContent = content
		}

		if ((content as ArrayBufferView).buffer) {
			//@ts-ignore
			writeableContent = (content as ArrayBufferView).buffer
		}

		if (content instanceof Blob) {
			writeableContent = await content.arrayBuffer()
		}

		if (!writeableContent) throw new Error('Can not convert content to writeable content!')

		try {
			await writeFile(join(this.basePath, path), new Uint8Array(writeableContent))
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to write "${path}"`)

			throw error
		}
	}

	// TODO: Optimize this later
	public async writeFileStreaming(path: string, stream: StreamableLike) {
		if (this.basePath === null) throw new Error('Base path not set!')

		path = resolve('/', path)

		const chunks: Uint8Array[] = []
		let totalLength = 0

		await new Promise<void>((resolve) => {
			stream.ondata = (error, data, final) => {
				chunks.push(data)
				totalLength += data.length

				if (final) resolve()
			}

			stream.start()
		})

		const content = new Uint8Array(totalLength)
		let writePosition = 0

		for (const chunk of chunks) {
			content.set(chunk, writePosition)

			writePosition += chunk.length
		}

		try {
			await writeFile(join(this.basePath, path), content)
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to write "${path}"`)

			throw error
		}
	}

	public async removeFile(path: string) {
		if (this.basePath === null) throw new Error('Base path not set!')

		try {
			await remove(join(this.basePath, path))
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to remove "${path}"`)

			throw error
		}
	}

	public async exists(path: string): Promise<boolean> {
		if (this.basePath === null) throw new Error('Base path not set!')

		return await exists(join(this.basePath, path))
	}

	public async makeDirectory(path: string) {
		if (this.basePath === null) throw new Error('Base path not set!')

		try {
			if (await this.exists(path)) return

			await mkdir(join(this.basePath, path))
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to make directory "${path}"`)

			throw error
		}
	}

	public async ensureDirectory(path: string) {
		if (this.basePath === null) throw new Error('Base path not set!')

		const directoryPath = dirname(path)

		if (await exists(join(this.basePath, directoryPath))) return

		try {
			await mkdir(join(this.basePath, directoryPath), { recursive: true })
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to ensure directory "${path}"`)

			throw error
		}
	}

	public async removeDirectory(path: string) {
		if (this.basePath === null) throw new Error('Base path not set!')

		try {
			if (!(await this.exists(path))) return

			await remove(join(this.basePath, path), { recursive: true })
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to remove directory "${path}"`)

			throw error
		}
	}

	public async readDirectoryEntries(path: string): Promise<BaseEntry[]> {
		if (this.basePath === null) throw new Error('Base path not set!')

		try {
			return (await readDir(join(this.basePath, path))).map(
				(entry) =>
					new BaseEntry(resolve('/', join(path, entry.name)), (entry.isDirectory ? 'directory' : 'file') as 'directory' | 'file')
			)
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read directory "${path}"`)

			throw error
		}
	}

	public async watch(path: string) {
		invoke('watch', { path: join(this.basePath, path) })
	}

	public async unwatch(path: string) {
		invoke('unwatch', { path: join(this.basePath, path) })
	}

	public async revealInFileExplorer(path: string) {
		await invoke('reveal_in_file_explorer', {
			path: join(this.basePath, path),
		})
	}
}
