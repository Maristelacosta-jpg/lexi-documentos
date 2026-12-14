import { useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  ArrowUp,
  Check,
  FileText,
  FolderOpen,
  LockKeyhole,
  Plus,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react'
import './App.css'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

const stopWords = new Set([
  'a', 'ao', 'aos', 'as', 'e', 'o', 'os', 'de', 'da', 'das', 'do', 'dos',
  'em', 'no', 'na', 'nos', 'nas', 'para', 'por', 'com', 'sem', 'que',
  'se', 'um', 'uma', 'uns', 'umas', 'como', 'mais', 'menos', 'é', 'são',
  'ser', 'sobre', 'entre', 'este', 'esta', 'esse', 'essa', 'pelo', 'pela',
])

function cleanText(text) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\s([,.!?;])/g, '$1')
    .trim()
}

function words(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .match(/[a-z0-9]{3,}/g) || []
}

function summarize(text, limit = 4) {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map(cleanText)
    .filter((sentence) => sentence.length > 45)

  if (!sentences.length) return 'Não encontrei texto suficiente para gerar um resumo.'

  const frequencies = {}
  words(text).forEach((word) => {
    if (!stopWords.has(word)) frequencies[word] = (frequencies[word] || 0) + 1
  })

  const ranked = sentences
    .map((sentence, index) => {
      const tokens = words(sentence)
      const score = tokens.reduce((sum, token) => sum + (frequencies[token] || 0), 0)
      return { sentence, index, score: score / Math.sqrt(tokens.length || 1) }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence)

  return ranked.join(' ')
}

function extractKeywords(text, limit = 8) {
  const frequencies = {}
  words(text).forEach((word) => {
    if (!stopWords.has(word) && word.length > 3) {
      frequencies[word] = (frequencies[word] || 0) + 1
    }
  })

  return Object.entries(frequencies)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word]) => word)
}

function answerQuestion(question, text) {
  const query = words(question).filter((word) => !stopWords.has(word))
  if (!query.length) return 'Faça uma pergunta sobre o conteúdo do documento.'

  const paragraphs = text
    .split(/\n+/)
    .map(cleanText)
    .filter((paragraph) => paragraph.length > 25)

  const ranked = paragraphs
    .map((paragraph) => {
      const tokens = new Set(words(paragraph))
      const matches = query.reduce((sum, word) => sum + (tokens.has(word) ? 1 : 0), 0)
      return { paragraph, matches }
    })
    .sort((a, b) => b.matches - a.matches)

  if (!ranked[0]?.matches) {
    return 'Não encontrei uma passagem claramente relacionada à sua pergunta. Tente usar termos que aparecem no documento.'
  }

  return `Encontrei esta passagem relevante:\n\n“${ranked[0].paragraph.slice(0, 700)}${ranked[0].paragraph.length > 700 ? '...' : ''}”`
}

async function readDocument(file) {
  if (file.type === 'text/plain' || file.name.toLowerCase().endsWith('.txt')) {
    return file.text()
  }

  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const buffer = await file.arrayBuffer()
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise
    const pages = []

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      const pageText = content.items.map((item) => item.str).join(' ')
      pages.push(pageText)
    }

    return pages.join('\n')
  }

  throw new Error('Formato não suportado')
}

function App() {
  const inputRef = useRef(null)
  const [documents, setDocuments] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Envie um PDF ou arquivo TXT para começar a análise.',
    },
  ])
  const [loading, setLoading] = useState(false)
  const [dragging, setDragging] = useState(false)

  const activeDocument = documents.find((document) => document.id === activeId)

  async function handleFiles(fileList) {
    const file = fileList?.[0]
    if (!file) return

    setLoading(true)
    setMessages([{ role: 'assistant', text: 'Lendo o documento...' }])

    try {
      const text = cleanText(await readDocument(file))
      if (text.length < 20) throw new Error('Não foi possível extrair texto deste arquivo')

      const document = {
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        text,
        summary: summarize(text),
        keywords: extractKeywords(text),
      }

      setDocuments((current) => [document, ...current])
      setActiveId(document.id)
      setMessages([
        {
          role: 'assistant',
          text: `Analisei **${file.name}**. Você pode pedir um resumo, encontrar temas principais ou fazer uma pergunta.`,
        },
      ])
    } catch (error) {
      setMessages([{ role: 'assistant', text: error.message || 'Não foi possível ler o documento.' }])
    } finally {
      setLoading(false)
    }
  }

  function sendQuestion(event) {
    event?.preventDefault()
    const query = question.trim()
    if (!query || loading) return

    if (!activeDocument) {
      setMessages((current) => [
        ...current,
        { role: 'user', text: query },
        { role: 'assistant', text: 'Envie um documento antes de fazer perguntas.' },
      ])
      setQuestion('')
      return
    }

    const normalized = query.toLowerCase()
    let answer

    if (normalized.includes('resum') || normalized.includes('sintet')) {
      answer = summarize(activeDocument.text, 5)
    } else if (normalized.includes('tema') || normalized.includes('palavra-chave') || normalized.includes('tópico')) {
      answer = `Principais temas encontrados: ${activeDocument.keywords.join(', ')}.`
    } else {
      answer = answerQuestion(query, activeDocument.text)
    }

    setMessages((current) => [
      ...current,
      { role: 'user', text: query },
      { role: 'assistant', text: answer },
    ])
    setQuestion('')
  }

  function selectDocument(document) {
    setActiveId(document.id)
    setMessages([
      {
        role: 'assistant',
        text: `Documento aberto: **${document.name}**. O que você gostaria de saber?`,
      },
    ])
  }

  function formatSize(size) {
    if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
    return `${(size / (1024 * 1024)).toFixed(1)} MB`
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Sparkles size={18} /></div>
          <span>Lexi</span>
          <span className="brand-local">LOCAL</span>
        </div>

        <button className="new-document" type="button" onClick={() => inputRef.current?.click()}>
          <Plus size={18} />
          Novo documento
        </button>

        <div className="library">
          <div className="section-label">
            <span>Biblioteca</span>
            <Search size={14} />
          </div>

          {documents.length === 0 ? (
            <div className="empty-library">
              <FolderOpen size={22} />
              <span>Sem documentos</span>
            </div>
          ) : (
            documents.map((document) => (
              <button
                className={`document-row ${document.id === activeId ? 'active' : ''}`}
                type="button"
                key={document.id}
                onClick={() => selectDocument(document)}
              >
                <div className="document-icon"><FileText size={16} /></div>
                <div className="document-meta">
                  <strong>{document.name}</strong>
                  <span>{formatSize(document.size)}</span>
                </div>
                {document.id === activeId && <Check size={14} className="document-check" />}
              </button>
            ))
          )}
        </div>

        <div className="privacy-card">
          <LockKeyhole size={15} />
          <div>
            <strong>Privacidade total</strong>
            <span>Arquivos processados localmente</span>
          </div>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <span className="eyebrow">Análise de documentos</span>
            <h1>{activeDocument?.name || 'Novo documento'}</h1>
          </div>
          {activeDocument && (
            <button className="replace-button" type="button" onClick={() => inputRef.current?.click()}>
              <Upload size={16} />
              Trocar arquivo
            </button>
          )}
        </header>

        <div className="content-grid">
          <section className="chat-panel">
            <div className="chat-messages">
              {!activeDocument && (
                <div
                  className={`drop-zone ${dragging ? 'dragging' : ''}`}
                  onDragEnter={() => setDragging(true)}
                  onDragLeave={() => setDragging(false)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault()
                    setDragging(false)
                    handleFiles(event.dataTransfer.files)
                  }}
                  onClick={() => inputRef.current?.click()}
                >
                  <div className="upload-icon"><Upload size={26} /></div>
                  <h2>Adicione um documento</h2>
                  <p>Arraste um PDF ou TXT aqui, ou clique para selecionar</p>
                  <button type="button">Selecionar arquivo</button>
                </div>
              )}

              {messages.map((message, index) => (
                <div className={`message ${message.role}`} key={`${message.role}-${index}`}>
                  {message.role === 'assistant' && (
                    <div className="assistant-avatar"><Sparkles size={15} /></div>
                  )}
                  <div className="message-bubble">
                    {message.text.split('\n').map((line, lineIndex) =>
                      line ? (
                        <p key={lineIndex}>{line.replace(/\*\*(.*?)\*\*/g, '$1')}</p>
                      ) : null,
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form className="composer" onSubmit={sendQuestion}>
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Faça uma pergunta sobre o documento..."
                aria-label="Pergunta sobre o documento"
              />
              <button type="submit" disabled={!question.trim() || loading} aria-label="Enviar pergunta">
                <ArrowUp size={18} />
              </button>
            </form>
          </section>

          <aside className="insights-panel">
            <div className="insights-heading">
              <span>Insights</span>
              {activeDocument && <span className="ready-dot">Pronto</span>}
            </div>

            {activeDocument ? (
              <>
                <article className="insight-card summary-card">
                  <h3>Resumo automático</h3>
                  <p>{activeDocument.summary}</p>
                </article>

                <article className="insight-card">
                  <h3>Palavras-chave</h3>
                  <div className="tags">
                    {activeDocument.keywords.map((keyword) => (
                      <button
                        type="button"
                        key={keyword}
                        onClick={() => setQuestion(`O que o documento diz sobre ${keyword}?`)}
                      >
                        {keyword}
                      </button>
                    ))}
                  </div>
                </article>

                <article className="insight-card stats-card">
                  <h3>Visão geral</h3>
                  <div className="stats">
                    <div><strong>{activeDocument.text.length.toLocaleString('pt-BR')}</strong><span>caracteres</span></div>
                    <div><strong>{activeDocument.text.trim().split(/\s+/).length.toLocaleString('pt-BR')}</strong><span>palavras</span></div>
                  </div>
                </article>
              </>
            ) : (
              <div className="no-insights">
                <Sparkles size={22} />
                <p>Os insights aparecerão depois que você adicionar um documento.</p>
              </div>
            )}
          </aside>
        </div>
      </section>

      <input
        ref={inputRef}
        className="hidden-input"
        type="file"
        accept=".pdf,.txt,application/pdf,text/plain"
        onChange={(event) => handleFiles(event.target.files)}
      />
    </main>
  )
}

export default App
