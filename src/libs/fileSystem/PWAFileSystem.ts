import { sep, parse, basename, join, resolve } from 'pathe'
import { BaseEntry, BaseFileSystem, StreamableLike } from './BaseFileSystem'
import { Ref, onMounted, onUnmounted, ref } from 'vue'
import { md5 } from 'js-md5'
import { Event } from '@/libs/event/Event'
import { Disposable } from '@/libs/disposeable/Disposeable'
import * as JSONC from 'jsonc-parser'
import { Settings } from '@/libs/settings/Settings'

export class PWAFileSystem extends BaseFileSystem implements Disposable {
	public baseHandle: FileSystemDirectoryHandle | null = null
	public reloaded: Event<undefined> = new Event()

	private cache: { [key: string]: string } = {}

	private pathsToWatch: string[] = []

	private checkForUpdateTimeout: number | null = null

	constructor(watchEnabled: boolean) {
		super()

		if (watchEnabled) this.checkForUpdates()
	}

	public get setup(): boolean {
		return this.baseHandle !== null
	}

	public dispose() {
		if (this.checkForUpdateTimeout !== null) clearTimeout(this.checkForUpdateTimeout)

		this.checkForUpdateTimeout = null
	}

	public setBaseHandle(handle: FileSystemDirectoryHandle) {
		this.baseHandle = handle

		this.reloaded.dispatch()
	}

	protected async traverse(path: string): Promise<FileSystemDirectoryHandle> {
		if (!this.baseHandle) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		const directoryNames = parse(path).dir.split(sep)

		if (directoryNames[0] === '' || directoryNames[0] === '.') directoryNames.shift()

		let currentHandle = this.baseHandle

		for (const directoryName of directoryNames) {
			if (directoryName === '') continue

			currentHandle = await currentHandle.getDirectoryHandle(directoryName)
		}

		return currentHandle
	}

	public async readFile(path: string): Promise<ArrayBuffer> {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const handle = await (await this.traverse(path)).getFileHandle(basename(path))

			const file = await handle.getFile()

			const reader = new FileReader()

			return new Promise((resolve) => {
				reader.onload = () => {
					resolve(reader.result as ArrayBuffer)
				}

				reader.readAsArrayBuffer(file)
			})
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read "${path}"`)

			throw error
		}
	}

	public async readFileJson(path: string): Promise<any> {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const handle = await (await this.traverse(path)).getFileHandle(basename(path))

			const file = await handle.getFile()

			const reader = new FileReader()

			const result = new Promise((resolve) => {
				reader.onload = () => {
					try {
						resolve(JSONC.parse(reader.result as string))
					} catch {
						resolve(undefined)
					}
				}

				reader.readAsText(file)
			})

			if (result === undefined) throw new Error(`Failed to read "${path}" as JSON`)

			return result
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read "${path}"`)

			throw error
		}
	}

	public async readFileText(path: string): Promise<string> {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const handle = await (await this.traverse(path)).getFileHandle(basename(path))

			const file = await handle.getFile()

			const reader = new FileReader()

			return new Promise((resolve) => {
				reader.onload = () => {
					resolve(reader.result as string)
				}

				reader.readAsText(file)
			})
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read "${path}"`)

			throw error
		}
	}

	public async readFileDataUrl(path: string): Promise<string> {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const handle = await (await this.traverse(path)).getFileHandle(basename(path))

			const file = await handle.getFile()

			const reader = new FileReader()

			return new Promise((resolve) => {
				reader.onload = () => {
					resolve(reader.result as string)
				}

				reader.readAsDataURL(file)
			})
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read "${path}"`)

			throw error
		}
	}

	public async writeFile(path: string, content: FileSystemWriteChunkType) {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const handle = await (
				await this.traverse(path)
			).getFileHandle(basename(path), {
				create: true,
			})

			const writable: FileSystemWritableFileStream = await handle.createWritable()

			await writable.write(content)
			await writable.close()
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to write "${path}"`, error)
		}
	}

	public async writeFileStreaming(path: string, stream: StreamableLike) {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const handle = await (
				await this.traverse(path)
			).getFileHandle(basename(path), {
				create: true,
			})

			const writable: FileSystemWritableFileStream = await handle.createWritable()
			let writeIndex = 0
			const writePromises: Promise<void>[] = []

			await new Promise<void>((resolve, reject) => {
				stream.ondata = (err, chunk, final) => {
					if (err) return reject(err)

					if (chunk) {
						writePromises.push(
							// @ts-ignore Weird TS giving errors about buffers
							writable.write({
								type: 'write',
								data: chunk,
								position: writeIndex,
							})
						)

						writeIndex += chunk.length
					}

					if (final) resolve()
				}

				if (stream.start) stream.start()
			})

			await Promise.all(writePromises)
			await writable.close()
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to write "${path}"`, error)
		}
	}

	public async removeFile(path: string) {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const baseHandle = await await this.traverse(path)

			await baseHandle.removeEntry(basename(path))
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to remove "${path}"`, error)
		}
	}

	public async ensureDirectory(path: string) {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const directoryNames = parse(path).dir.split(sep)

			if (directoryNames[0] === '' || directoryNames[0] === '.') directoryNames.shift()

			let currentHandle = this.baseHandle

			for (const directoryName of directoryNames) {
				if (directoryName === '') continue

				currentHandle = await currentHandle.getDirectoryHandle(directoryName, {
					create: true,
				})
			}
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to ensure directory "${path}"`)

			throw error
		}
	}

	public async readDirectoryEntries(path: string): Promise<BaseEntry[]> {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const handle = path === '/' ? this.baseHandle : await (await this.traverse(path)).getDirectoryHandle(basename(path))
			const handleEntries = handle.entries()

			const entries = []

			for await (const handleEntry of handleEntries) {
				if (handleEntry[0].endsWith('.crswap')) continue

				entries.push(new BaseEntry(join(path, handleEntry[0]), handleEntry[1].kind))
			}

			return entries
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to read directory entries of "${path}"`)

			throw error
		}
	}

	public async makeDirectory(path: string) {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const rootHandle = await await this.traverse(path)

			await rootHandle.getDirectoryHandle(basename(path), {
				create: true,
			})
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to make directory "${path}"`)

			throw error
		}
	}

	public async removeDirectory(path: string) {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		try {
			const rootHandle = await await this.traverse(path)

			rootHandle.removeEntry(basename(path), {
				recursive: true,
			})
		} catch (error) {
			if (Settings.get('logFileSystemErrors')) console.error(`Failed to remove directory "${path}"`)

			throw error
		}
	}

	public async exists(path: string): Promise<boolean> {
		if (this.baseHandle === null) throw new Error('Base handle not set!')

		path = this.resolvePath(path)

		const itemNames = path.split(sep)
		if (itemNames[0] === '') itemNames.shift()

		let currentHandle = this.baseHandle

		for (let nameIndex = 0; nameIndex < itemNames.length; nameIndex++) {
			const name = itemNames[nameIndex]

			const entries = await currentHandle.entries()
			let newHandle: FileSystemDirectoryHandle | FileSystemFileHandle | null = null

			for await (const entry of entries) {
				if (entry[0] !== name) continue

				newHandle = entry[1]

				break
			}

			if (newHandle === null) return false

			if (nameIndex < itemNames.length - 1 && newHandle.kind !== 'directory') return false

			if (nameIndex === itemNames.length - 1) return true

			currentHandle = <FileSystemDirectoryHandle>newHandle
		}

		return true
	}

	public async hasPermissions(handle: FileSystemDirectoryHandle | FileSystemFileHandle): Promise<boolean> {
		if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') return true

		return false
	}

	public async ensurePermissions(handle: FileSystemDirectoryHandle | FileSystemFileHandle): Promise<boolean> {
		if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') return true

		try {
			if ((await handle.requestPermission({ mode: 'readwrite' })) === 'granted') return true
		} catch {}

		return false
	}

	public async watch(path: string) {
		path = this.resolvePath(path)

		await this.indexPath(path)

		this.pathsToWatch.push(path)
	}

	public async unwatch(path: string) {
		path = this.resolvePath(path)

		this.pathsToWatch.splice(this.pathsToWatch.indexOf(path), 1)
	}

	public useSetup(): Ref<boolean> {
		const setup = ref(this.setup)

		const me = this

		function updatedFileSystem() {
			setup.value = me.setup
		}

		let disposable: Disposable

		onMounted(() => (disposable = me.reloaded.on(updatedFileSystem)))
		onUnmounted(() => disposable.dispose())

		return setup
	}

	private async checkForUpdates() {
		for (const path of this.pathsToWatch) {
			await this.checkForUpdate(path)
		}

		this.checkForUpdateTimeout = setTimeout(() => {
			this.checkForUpdates()
		}, 1000)
	}

	private async generateFileHash(path: string): Promise<string> {
		const hash = md5.create()
		hash.update(await this.readFile(path))

		return hash.hex()
	}

	private async indexPath(path: string) {
		const entries = await this.readDirectoryEntries(path)
		entries.sort((a, b) => a.path.localeCompare(b.path))

		let hash = ''

		for (const entry of entries) {
			if (this.watchPathsToIgnore.includes(entry.path)) continue

			hash += entry.path + '\n'

			if (entry.kind === 'file') this.cache[entry.path] = await this.generateFileHash(entry.path)

			if (entry.kind === 'directory') await this.indexPath(entry.path)
		}

		this.cache[path] = hash
	}

	private async checkForUpdate(path: string) {
		const entries = await this.readDirectoryEntries(path)
		entries.sort((a, b) => a.path.localeCompare(b.path))

		let hash = ''

		for (const entry of entries) {
			if (this.watchPathsToIgnore.includes(entry.path)) continue

			hash += entry.path + '\n'

			if (entry.kind === 'file') {
				let fileHash = await this.generateFileHash(entry.path)

				if (this.cache[entry.path] !== fileHash) {
					this.pathUpdated.dispatch(this.resolvePath(entry.path))
				}

				this.cache[entry.path] = fileHash
			}

			if (entry.kind === 'directory') await this.checkForUpdate(entry.path)
		}

		if (this.cache[path] !== hash) {
			const previousPaths = (this.cache[path] ?? '').split('\n').filter((path) => path.length > 0)
			const newPaths = hash.split('\n').filter((path) => path.length > 0)

			for (const previousPath of previousPaths) {
				if (!newPaths.includes(previousPath)) {
					this.pathUpdated.dispatch(this.resolvePath(previousPath))
				}
			}

			for (const newPath of newPaths) {
				if (!previousPaths.includes(newPath)) {
					this.pathUpdated.dispatch(this.resolvePath(newPath))
				}
			}

			this.pathUpdated.dispatch(path)
		}

		this.cache[path] = hash
	}

	protected resolvePath(path: string) {
		return resolve('/', path)
	}
}
