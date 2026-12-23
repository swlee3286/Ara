/// <reference types="vitest/config" />
import { copyFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** 더블클릭으로 여는 화면. 빌드할 때마다 폴더 맨 위에 새로 놓는다. docs 폴더의 것은 저장소의 사이트에서 열린다. */
const PAGES = {
  game: { input: 'index.html', results: ['도로주행.html', 'docs/index.html'] },
  check: { input: 'check.html', results: ['지도확인.html'] },
};

export default defineConfig(({ mode }) => {
  const { input, results } = PAGES[mode === 'check' ? 'check' : 'game'];
  return {
    plugins: [viteSingleFile(), { name: 'copy-result', writeBundle: ({ dir }) => results.forEach((result) => copyFileSync(`${dir}/${input}`, result)) }],
    build: { rolldownOptions: { input }, chunkSizeWarningLimit: 8000 },
    // 다른 일로 바쁜 컴퓨터에서도 지도 전체를 살피는 시험이 시간에 걸려 떨어지지 않게 한다.
    test: { testTimeout: 30_000 },
  };
});
