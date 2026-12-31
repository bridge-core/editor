import { sendAndWait } from '@/libs/worker/Communication'
import { BaseEntry, BaseFileSystem } from './BaseFileSystem'
import { Disposable } from '@/libs/disposeable/Disposeable'

export class WorkerFileSystemEntryPoint implements Disposable {
	public boundOnWorkerMessage: (event: MessageEvent) => void

	constructor(
		public worker: Worker,
		private fileSystem: BaseFileSystem,
		private name: string = 'fileSystem'
	) {
		this.boundOnWorkerMessage = this.onWorkerMessage.bind(this)

		worker.addEventListener('message', this.boundOnWorkerMessage)
	}

	private async onWorkerMessage(event: MessageEvent) {
		if (!event.data) return
		if (event.data.fileSystemName !== this.name) return

		try {
			if (event.data.action === 'readFile') {
				const data = await this.fileSystem.readFile(event.data.path)

				this.worker.postMessage(
					{
						arrayBuffer: data,
						id: event.data.id,
						fileSystemName: this.name,
					},
					[data]
				)
			}

			if (event.data.action === 'writeFile') {
				await this.fileSystem.writeFile(event.data.path, event.data.content)

				this.worker.postMessage({
					id: event.data.id,
					fileSystemName: this.name,
				})
			}

			if (event.data.action === 'readDirectoryEntries') {
				const entries = await this.fileSystem.readDirectoryEntries(event.data.path)

				this.worker.postMessage({
					entries,
					id: event.data.id,
					fileSystemName: this.name,
				})
			}

			if (event.data.action === 'makeDirectory') {
				await this.fileSystem.makeDirectory(event.data.path)

				this.worker.postMessage({
					id: event.data.id,
					fileSystemName: this.name,
				})
			}

			if (event.data.action === 'ensureDirectory') {
				await this.fileSystem.ensureDirectory(event.data.path)

				this.worker.postMessage({
					id: event.data.id,
					fileSystemName: this.name,
				})
			}

			if (event.data.action === 'exists') {
				this.worker.postMessage({
					exists: await this.fileSystem.exists(event.data.path),
					id: event.data.id,
					fileSystemName: this.name,
				})
			}

			if (event.data.action === 'removeFile') {
				await this.fileSystem.removeFile(event.data.path)

				this.worker.postMessage({
					id: event.data.id,
					fileSystemName: this.name,
				})
			}

			if (event.data.action === 'removeDirectory') {
				await this.fileSystem.removeDirectory(event.data.path)

				this.worker.postMessage({
					id: event.data.id,
					fileSystemName: this.name,
				})
			}
		} catch (error) {
			this.worker.postMessage({
				id: event.data.id,
				fileSystemName: this.name,
				error: error,
			})
		} // TODO: We should send errors as responses so that they can be handled on the worker
	}

	public dispose() {
		this.worker.removeEventListener('message', this.boundOnWorkerMessage)
	}
}

export class WorkerFileSystemEndPoint extends BaseFileSystem {
	constructor(private name: string = 'fileSystem') {
		super()
	}

	private handleError(message: { id: string; fileSystemName: string; error?: Error; [key: string]: any }) {
		if (message.error) throw message.error

		return message
	}

	public async readFile(path: string): Promise<ArrayBuffer> {
		// console.log('Worker read file', path)

		return this.handleError(
			await sendAndWait({
				action: 'readFile',
				path,
				fileSystemName: this.name,
			})
		).arrayBuffer
	}

	public async writeFile(path: string, content: string) {
		// console.log('Worker write file', path)

		this.handleError(
			await sendAndWait({
				action: 'writeFile',
				path,
				content,
				fileSystemName: this.name,
			})
		)
	}

	public async readDirectoryEntries(path: string): Promise<BaseEntry[]> {
		// console.log('Worker read directory entries', path)

		return this.handleError(
			await sendAndWait({
				action: 'readDirectoryEntries',
				path,
				fileSystemName: this.name,
			})
		).entries
	}

	public async makeDirectory(path: string) {
		// console.log('Worker make directory', path)

		this.handleError(
			await sendAndWait({
				action: 'makeDirectory',
				path,
				fileSystemName: this.name,
			})
		)
	}

	public async ensureDirectory(path: string) {
		// console.log('Worker ensure directory', path)

		this.handleError(
			await sendAndWait({
				action: 'ensureDirectory',
				path,
				fileSystemName: this.name,
			})
		)
	}

	public async exists(path: string): Promise<boolean> {
		// console.log('Worker exists', path)

		return this.handleError(
			await sendAndWait({
				action: 'exists',
				path,
				fileSystemName: this.name,
			})
		).exists
	}

	public async removeFile(path: string) {
		// console.log('Removing file', path)

		return this.handleError(
			await sendAndWait({
				action: 'removeFile',
				path,
				fileSystemName: this.name,
			})
		).exists
	}

	public async removeDirectory(path: string) {
		// console.log('Removing directory', path)

		return this.handleError(
			await sendAndWait({
				action: 'removeDirectory',
				path,
				fileSystemName: this.name,
			})
		).exists
	}
}
