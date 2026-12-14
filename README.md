# DodoFlix

Web app local para organizar e assistir a uma coleção própria de filmes e séries. A aplicação usa Express, HTML, CSS e JavaScript; vídeos e imagens ficam no disco do computador que executa o servidor.

## Iniciar

1. Instale Node.js 20 ou superior.
2. Abra um terminal nesta pasta (`web`) e rode `npm install`.
3. Rode `npm start` e abra `http://localhost:4173`.
4. Crie a primeira conta. Ela recebe o papel de administrador; as contas seguintes têm bibliotecas próprias.

O primeiro usuário é administrador; sua senha de login local também protege as ações administrativas. As contas ficam neste servidor, não na Netflix. Senhas são armazenadas com scrypt e a sessão usa cookie HTTP-only.

## Conteúdo

- Filmes: MP4, M4V, WebM, MOV ou MKV.
- Séries: crie a ficha e depois envie cada episódio com temporada, número e título.
- Capas e banners: JPG, PNG, WebP ou AVIF.
- O limite padrão é 20 GB por arquivo; ajuste com `MAX_UPLOAD_BYTES`.
- Os arquivos e o catálogo são gravados em `web/data`. Faça cópia dessa pasta para manter seu acervo.

O servidor escuta apenas em `127.0.0.1` por padrão. Para acesso na rede local, defina `HOST=0.0.0.0`; escolha uma senha forte e exponha o servidor apenas em uma rede confiável.

## GitHub Pages

O diretório `docs/` contém a versão estática para Pages. Nela, contas, metadados e vídeos ficam no navegador de cada pessoa (localStorage e IndexedDB); não existe sincronização entre pessoas ou aparelhos. O servidor Node local grava os arquivos no disco e oferece bibliotecas por conta. Para publicar o Pages, selecione a branch `main` e a pasta `/docs` nas configurações do repositório.

Esta versão não inclui transcodificação: a reprodução depende de codecs compatíveis com o navegador, então H.264 em MP4 costuma funcionar melhor. Continua assistindo e Minha lista ficam salvos no navegador de cada conta.
