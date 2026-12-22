import { copyFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** 더블클릭으로 여는 화면. 빌드할 때마다 폴더 맨 위에 새로 놓는다. */
const PAGES = {
  game: { input: 'index.html', result: '도로주행.html' },
  check: { input: 'check.html', result: '지도확인.html' },
};

export default defineConfig(({ mode }) => {
  const { input, result } = PAGES[mode === 'check' ? 'check' : 'game'];
  return {
    plugins: [viteSingleFile(), { name: 'copy-result', writeBundle: ({ dir }) => copyFileSync(`${dir}/${input}`, result) }],
    build: { rolldownOptions: { input }, chunkSizeWarningLimit: 8000 },
  };
});
