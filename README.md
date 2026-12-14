# Lexi

Aplicativo em português para resumir e explorar documentos PDF ou TXT. A extração
de texto, os resumos e as respostas são processados localmente no navegador; os
arquivos não são enviados a um servidor.

## Executar localmente

```sh
npm install
npm run dev
```

## Publicar no Streamlit Community Cloud

O repositório também inclui `streamlit_app.py`, uma versão Python do Lexi:

1. Abra [share.streamlit.io](https://share.streamlit.io/) e entre com sua conta.
2. Selecione **Create app** e escolha o repositório `Maristelacosta-jpg/lexi-documentos`.
3. Use a branch `main` e o arquivo principal `streamlit_app.py`.
4. Selecione **Deploy**.

Esta versão processa os documentos no servidor do Streamlit, não apenas no navegador.
Não envie arquivos confidenciais. Os resumos são extrativos e a busca é baseada em
palavras; a versão não usa um modelo de IA generativa.

## Publicação

O GitHub Actions compila o aplicativo e publica em GitHub Pages sempre que há
uma atualização na branch `main`.
