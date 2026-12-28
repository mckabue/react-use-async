import { defineConfig } from 'vite'
import { resolve } from 'path'
import dts from 'vite-plugin-dts'

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      name: 'ReactUseAsync',
      formats: ['es', 'cjs'],
      fileName: (format: string) =>
        format === 'es' ? 'index.mjs' : 'index.cjs.js',
    },
    rollupOptions: {
      external: ['react', 'react-dom', 'react/jsx-runtime'],
      output: {
        globals: {
          react: 'React',
          'react-dom': 'ReactDOM',
        },
      },
    },
    sourcemap: true,
    minify: 'terser',
  },
  plugins: [
    dts({
      bundleTypes: true,
      tsconfigPath: './tsconfig.json',
    }),
  ],
})
