/** Test helpers: load files from test-data through the real pipeline. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadTable } from '@/lib/table/load';

export const TEST_DATA = join(__dirname, '..', '..', '..', 'test-data');

export function fixture(name: string): Uint8Array {
	return new Uint8Array(readFileSync(join(TEST_DATA, 'fixtures', name)));
}

export function loadFixture(name: string, opts: { delimiter?: string; hasHeader?: boolean } = {}) {
	return loadTable(fixture(name), { fileName: name, hints: { dateOrder: 'dmy' }, ...opts });
}

/** Every data file under test-data (the owner's files and fixtures), excluding generated large files. */
export function allTestFiles(): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(dir)) {
			const p = join(dir, name);
			if (statSync(p).isDirectory()) {
				if (name !== 'generated') walk(p);
			} else if (!name.startsWith('.') && !/\.(md|txt\.md)$/i.test(name) && !/^readme/i.test(name)) {
				out.push(relative(TEST_DATA, p));
			}
		}
	};
	walk(TEST_DATA);
	return out.sort();
}
