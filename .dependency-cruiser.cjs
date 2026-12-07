// G4, G6, G7, G8 e G9 (enunciado) e G12 (própria): regras de dependência. O nome de cada regra é o ID que aparece na lista do `npm run gates`.
// tsPreCompilationDeps: true faz imports só de tipo (import type, export type) contarem como dependência.
const EXPRESS_OU_MULTER = '^(express|multer)$|(^|/)node_modules/(@types/)?(express|multer)/'

module.exports = {
  forbidden: [
    {
      name: 'G4',
      comment: 'A camada http/ não fala com o banco: nada de @prisma/client nem de repositories/. Use um serviço.',
      severity: 'error',
      from: { path: '^api/src/http/' },
      to: { path: ['^api/src/repositories/', '^@prisma/client', '(^|/)node_modules/(@prisma/client|\.prisma)/'] },
    },
    {
      name: 'G6',
      comment: 'services/ não conhece HTTP: nada de express, multer ou api/src/http/ (nem import de tipo).',
      severity: 'error',
      from: { path: '^api/src/services/' },
      to: { path: [EXPRESS_OU_MULTER, '^api/src/http/'] },
    },
    {
      name: 'G7',
      comment: 'O pacote openai só pode ser importado em api/src/integrations/.',
      severity: 'error',
      from: { path: '^(api|web)/', pathNot: '^api/src/integrations/' },
      to: { path: '^openai($|/)|(^|/)node_modules/openai/' },
    },
    {
      name: 'G8',
      comment: 'O front (web/) não importa nada de api/, nem tipos. Duplique o tipo em web/src/.',
      severity: 'error',
      from: { path: '^web/' },
      to: { path: '^api/' },
    },
    {
      name: 'G9',
      comment: 'Sem import circular em api/src nem em web/src.',
      severity: 'error',
      from: { path: '^(api|web)/src/' },
      to: { circular: true },
    },
    {
      name: 'G12',
      comment:
        'Regra própria: teste unitário (api/src/**/*.test.ts) roda sem banco. Não importa @prisma/client, ' +
        'repositories/prisma nem o container (que instancia os repositórios reais). Use repositórios fake.',
      severity: 'error',
      from: { path: '^api/src/.+\\.test\\.ts$' },
      to: {
        path: [
          '^@prisma/client',
          '(^|/)node_modules/(@prisma/client|\\.prisma)/',
          '^api/src/repositories/prisma\\.ts$',
          '^api/src/container\\.ts$',
        ],
      },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    detectProcessBuiltinModuleCalls: true,
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.d.ts', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'],
    },
  },
}
