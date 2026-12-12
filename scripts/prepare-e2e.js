import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const fixtureRoot = path.resolve(root, '.tmp', 'e2e');
const expectedParent = path.resolve(root, '.tmp');
if (path.dirname(fixtureRoot) !== expectedParent)
  throw new Error('Refusing to prepare fixtures outside .tmp');
await rm(fixtureRoot, { recursive: true, force: true });

const libraryPath = path.join(fixtureRoot, 'Acceptance.library');
const imagesPath = path.join(libraryPath, 'images');
await mkdir(imagesPath, { recursive: true });

const onePixelJpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=',
  'base64',
);
const onePixelPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zr9sAAAAASUVORK5CYII=',
  'base64',
);
const landscapeSvg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800" viewBox="0 0 1600 800"><rect width="1600" height="800" fill="#65a30d"/></svg>',
);
const mtime = {};
for (let index = 1; index <= 75; index++) {
  const id = `bird-${index.toString().padStart(3, '0')}`;
  const name = `Bird ${index.toString().padStart(3, '0')}`;
  const isFitFixture = index === 1;
  const extension = isFitFixture ? 'svg' : 'jpg';
  const original = isFitFixture ? landscapeSvg : onePixelJpeg;
  const theme = `theme-${((index - 1) % 3) + 1}`;
  const topic = `topic-${((index - 1) % 6) + 1}`;
  const infoPath = path.join(imagesPath, `${id}.info`);
  await mkdir(infoPath);
  await Promise.all([
    writeFile(path.join(infoPath, `${name}.${extension}`), original),
    writeFile(path.join(infoPath, `${name}_thumbnail.png`), onePixelPng),
    writeFile(
      path.join(infoPath, 'metadata.json'),
      JSON.stringify({
        id,
        name,
        ext: extension,
        size: original.length,
        mtime: index,
        width: isFitFixture ? 1600 : 1,
        height: isFitFixture ? 800 : 1,
        folders: ['birds'],
        tags: ['bird', index % 2 ? 'odd' : 'even', theme, topic],
        palettes:
          index % 2
            ? [
                { color: [225, 29, 72], ratio: 52 },
                { color: [244, 244, 245], ratio: 24 },
              ]
            : [
                { color: [59, 130, 246], ratio: 58 },
                { color: [39, 39, 42], ratio: 22 },
              ],
      }),
    ),
  ]);
  mtime[id] = index;
}

await Promise.all([
  writeFile(
    path.join(libraryPath, 'metadata.json'),
    JSON.stringify({
      folders: [{ id: 'birds', name: 'Birds', children: [] }],
      modificationTime: Date.now(),
      applicationVersion: 'acceptance',
    }),
  ),
  writeFile(path.join(libraryPath, 'mtime.json'), JSON.stringify(mtime)),
  writeFile(
    path.join(libraryPath, 'tags.json'),
    JSON.stringify([
      'bird',
      'odd',
      'even',
      'theme-1',
      'theme-2',
      'theme-3',
      'topic-1',
      'topic-2',
      'topic-3',
      'topic-4',
      'topic-5',
      'topic-6',
    ]),
  ),
  writeFile(
    path.join(fixtureRoot, 'setup-config.json'),
    JSON.stringify({ libraryPath: '', browseRoots: [fixtureRoot] }),
  ),
  writeFile(
    path.join(fixtureRoot, 'existing-config.json'),
    JSON.stringify({ libraryPath, browseRoots: [fixtureRoot] }),
  ),
]);

console.log(`Prepared Playwright library at ${libraryPath}`);
