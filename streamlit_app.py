from __future__ import annotations

import hashlib
import re
import unicodedata
from collections import Counter
from io import BytesIO
from pathlib import Path

import streamlit as st
from pypdf import PdfReader
from pypdf.errors import PdfReadError


STOP_WORDS = {
    "a", "ao", "aos", "as", "com", "como", "da", "das", "de", "do", "dos",
    "e", "em", "entre", "essa", "esse", "esta", "este", "mais", "menos",
    "na", "nas", "no", "nos", "o", "os", "para", "pela", "pelo", "por",
    "que", "se", "sem", "ser", "sao", "sobre", "um", "uma", "umas", "uns",
}


def normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.lower())
    return "".join(char for char in decomposed if unicodedata.category(char) != "Mn")


def tokenize(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]{3,}", normalize(text))


def extract_document(name: str, data: bytes) -> str:
    if name.lower().endswith(".txt"):
        return data.decode("utf-8-sig").strip()

    reader = PdfReader(BytesIO(data), strict=False)
    if reader.is_encrypted:
        raise ValueError("Este PDF está protegido por senha.")

    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n\n".join(pages).strip()


def summarize(text: str, limit: int = 5) -> str:
    sentences = [
        re.sub(r"\s+", " ", sentence).strip()
        for sentence in re.split(r"(?<=[.!?])\s+", re.sub(r"\s+", " ", text))
        if len(sentence.strip()) > 45
    ]
    if not sentences:
        return "Não encontrei texto suficiente para resumir."

    frequencies = Counter(
        word for word in tokenize(text) if word not in STOP_WORDS
    )
    ranked = []
    for index, sentence in enumerate(sentences):
        words = tokenize(sentence)
        score = sum(frequencies[word] for word in words if word not in STOP_WORDS)
        ranked.append((score / max(len(words) ** 0.5, 1), index, sentence))

    selected = sorted(sorted(ranked, reverse=True)[:limit], key=lambda item: item[1])
    return " ".join(sentence for _, _, sentence in selected)


def extract_keywords(text: str, limit: int = 8) -> list[str]:
    frequencies = Counter(
        word for word in tokenize(text)
        if word not in STOP_WORDS and len(word) > 3
    )
    return [word for word, _ in frequencies.most_common(limit)]


def answer_question(question: str, text: str, summary: str, keywords: list[str]) -> str:
    normalized_question = normalize(question)
    if any(term in normalized_question for term in ("resumo", "resuma", "resumir", "sintese")):
        return summary
    if any(term in normalized_question for term in ("palavra-chave", "palavras-chave", "tema", "topico")):
        return f"Principais temas encontrados: {', '.join(keywords)}."

    query = {word for word in tokenize(question) if word not in STOP_WORDS}
    if not query:
        return "Faça uma pergunta sobre o conteúdo do documento."

    sentences = [
        re.sub(r"\s+", " ", sentence).strip()
        for sentence in re.split(r"(?<=[.!?])\s+", re.sub(r"\s+", " ", text))
        if len(sentence.strip()) > 25
    ]
    ranked = []
    for sentence in sentences:
        sentence_words = set(tokenize(sentence))
        matches = len(query & sentence_words)
        if matches:
            ranked.append((matches, sentence))

    ranked.sort(key=lambda item: item[0], reverse=True)
    if not ranked:
        return (
            "Não encontrei uma passagem claramente relacionada. "
            "Tente usar termos que aparecem no documento."
        )

    return "Trechos relacionados:\n\n" + "\n\n".join(
        f"• {sentence[:600]}" for _, sentence in ranked[:3]
    )


st.set_page_config(
    page_title="Lexi — Análise de documentos",
    page_icon="📄",
    layout="wide",
)

st.title("✦ Lexi")
st.caption("Resumos e perguntas sobre documentos, em português.")

with st.sidebar:
    st.subheader("Seu documento")
    uploaded_file = st.file_uploader(
        "Envie um arquivo PDF ou TXT",
        type=["pdf", "txt"],
        help="PDFs digitalizados como imagem precisam de OCR, que esta versão não inclui.",
    )
    sample_path = Path(__file__).parent / "public" / "arquivo-de-exemplo.pdf"
    if sample_path.exists():
        st.download_button(
            "Baixar PDF de exemplo",
            data=sample_path.read_bytes(),
            file_name="arquivo-de-exemplo.pdf",
            mime="application/pdf",
            use_container_width=True,
        )
    st.divider()
    st.caption(
        "Privacidade: nesta versão, o arquivo é enviado ao servidor do Streamlit "
        "para processamento. Evite documentos confidenciais."
    )

if "loaded_digest" not in st.session_state:
    st.session_state.loaded_digest = None
if "document" not in st.session_state:
    st.session_state.document = None
if "messages" not in st.session_state:
    st.session_state.messages = []
if "load_error" not in st.session_state:
    st.session_state.load_error = None

if uploaded_file is not None:
    file_data = uploaded_file.getvalue()
    digest = hashlib.sha256(file_data).hexdigest()
    if digest != st.session_state.loaded_digest:
        st.session_state.loaded_digest = digest
        st.session_state.document = None
        st.session_state.messages = []
        st.session_state.load_error = None
        try:
            document_text = extract_document(uploaded_file.name, file_data)
            if len(document_text) < 20:
                raise ValueError(
                    "Não encontrei texto suficiente. O PDF pode ser digitalizado "
                    "como imagem; tente um arquivo com texto selecionável."
                )
            st.session_state.document = {
                "name": uploaded_file.name,
                "text": document_text,
                "summary": summarize(document_text),
                "keywords": extract_keywords(document_text),
            }
        except (PdfReadError, UnicodeDecodeError, ValueError) as error:
            st.session_state.load_error = str(error)

if st.session_state.load_error:
    st.error(f"Não foi possível ler o documento: {st.session_state.load_error}")

document = st.session_state.document
if document:
    st.subheader(document["name"])
    chat_column, insights_column = st.columns([1.7, 1], gap="large")

    with chat_column:
        st.markdown("#### Converse com o documento")
        st.caption(
            "As respostas usam busca por trechos e resumo extrativo; "
            "esta versão não usa um modelo de IA generativa."
        )

        if not st.session_state.messages:
            st.info("Peça um resumo, explore os temas ou faça uma pergunta.")

        prompt = st.chat_input("Faça uma pergunta sobre o documento...")
        if prompt:
            st.session_state.messages.append({"role": "user", "text": prompt})
            response = answer_question(
                prompt, document["text"], document["summary"], document["keywords"]
            )
            st.session_state.messages.append({"role": "assistant", "text": response})

        for message in st.session_state.messages:
            with st.chat_message(message["role"]):
                st.text(message["text"])

    with insights_column:
        st.markdown("#### Resumo automático")
        st.write(document["summary"])
        st.markdown("#### Palavras-chave")
        st.write(" · ".join(document["keywords"]) or "Nenhuma palavra-chave encontrada.")
        word_count = len(document["text"].split())
        st.metric("Palavras no documento", f"{word_count:,}".replace(",", "."))
else:
    st.markdown("### Comece adicionando um documento")
    st.write("Envie um PDF ou TXT na barra lateral para ver o resumo e explorar o conteúdo.")
