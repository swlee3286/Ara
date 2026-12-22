import { copyFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** 더블클릭으로 여는 확인 화면. 빌드할 때마다 폴더 맨 위에 새로 놓는다. */
const RESULT = '지도확인.html';

export default defineConfig({
  plugins: [
    viteSingleFile(),
    { name: 'copy-result', writeBundle: ({ dir }) => copyFileSync(`${dir}/check.html`, RESULT) },
  ],
  build: { rolldownOptions: { input: 'check.html' } },
});
