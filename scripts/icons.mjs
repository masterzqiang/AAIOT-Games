import { mkdir, writeFile } from 'node:fs/promises'
const paths = {
  home: 'M3 10L12 2 21 10V21H15V13H9V21H3Z',
  tree: 'M9 3h6v6H9zM3 16h6v6H3zM15 16h6v6h-6zM12 9v4M6 16v-3h12v3',
  book: 'M12 6C10 3 6 3 2 4v15c5-1 8 0 10 2 2-2 5-3 10-2V4C18 3 14 3 12 6v15',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 6.5v.5',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  back: 'M15 4l-8 8 8 8',
  next: 'M9 4l8 8-8 8',
  play: 'M6 4q0-2 2-1l13 8q1.5 1 0 2L8 21q-2 1-2-1Z',
  talk: 'M21 11.5a9 9 0 0 1-13 8.2l-6 1.5 1.8-5.8A9 9 0 1 1 21 11.5Z',
  check: 'M4 12l5 5L20 6',
  edit: 'M4 16L16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1ZM14 6l4 4',
  shuffle: 'M3 6h2c6 0 8 12 14 12h2m-4-4 4 4-4 4M3 18h2q3 0 5-4M14 9q2-3 5-3h2m-4-4 4 4-4 4',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 8 0 0 1 16 0',
  expand: 'M14 3h7v7M21 3l-7 7m-4 4-7 7m0-7v7h7',
  trophy: 'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7m11-7h4q0 7-5 7M12 15v6M7 21h10',
  refresh: 'M20 10a8 8 0 1 0 0 5M20 4v6h-6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  hand: 'M7 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-7a1.5 1.5 0 0 1 3 0v8-5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-12 5l-5-6q-1-3 2-2l3 3z',
  upload: 'M3 14v6h18v-6M12 16V3m-5 5 5-5 5 5',
}
const dest = 'miniprogram/assets/ui/'
await mkdir(dest, { recursive: true })
for (const [name, d] of Object.entries(paths)) {
  const colors = ['home', 'tree', 'book', 'info'].includes(name)
    ? { off: '#536387', on: '#2352ff' }
    : ['arrow', 'back', 'next', 'check', 'refresh'].includes(name)
      ? { ink: '#102154', white: '#ffffff', blue: '#2352ff' }
      : { '': ['expand', 'trophy'].includes(name) ? '#ffdf35' : name === 'shuffle' ? '#ffffff' : '#102154' }
  for (const [key, color] of Object.entries(colors))
    await writeFile(
      dest + name + (key ? '-' + key : '') + '.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="' +
        d +
        '" fill="none" stroke="' +
        color +
        '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    )
}
