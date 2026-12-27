import { describe, expect, it } from 'vitest';
import { inspectPackage } from '../../vendor/embedding/package-reader.min.js';

describe('viewer entry point and editor fallback', () => {
  it.each([
    [['index.htm', 'index.html'], 'old.elp', 'index.html', false],
    [['index.htm'], 'project.elpx', 'index.htm', false],
    [['contentv3.xml'], 'old.zip', null, true],
    [['data.dat'], 'project.ELP', null, true],
    [['other/contentv3.xml', 'other/index.html'], 'random.zip', null, false],
  ] as const)('classifies %j in %s', (paths, filename, indexEntry, legacy) => {
    const entries = new Map(paths.map(path => [path, new Uint8Array()]));
    expect(inspectPackage(entries, filename)).toEqual({ indexEntry, legacy });
  });
});
