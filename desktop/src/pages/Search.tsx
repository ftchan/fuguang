import { ListTime } from "../components/ListTime"
import { SearchField } from "@heroui/react"
import { SearchMatch } from "../components/SearchMatch"
import { searchSource } from '@yumo/core/domain/knowledge.ts';
import { openInternal } from '../services/knowledge';
import { useEffect, useRef, useState } from "react"
import { Action, Icon, EmptyState, PageHeader } from "../components/Design"
import { VirtualList } from "../components/VirtualList"
import { useDocuments } from "../services/paging"
import { useQuery } from "../services/hooks"
import { repo, changed } from "../services/data"
import { normalizeSearch } from "@yumo/core/domain/document.ts"
import { LibraryMark } from '../components/LibraryMark'

function SearchResultIcon({kind,cover,id}:{kind:'note'|'memo'|'library';cover?:string;id?:string}) {
  if (kind === 'library') return <LibraryMark id={id ?? ""} cover={cover} className="search-color-icon" size={20}/>
  return <Icon name={kind === "memo" ? "memoNav" : "file"} size={20}/>
}
export function Search({
  onDocument,
  onLibrary,
  notify,
}: {
  onDocument(id: string): void
  onLibrary(id: string): void
  notify(s: string): void
}) {
  const input = useRef<HTMLInputElement>(null)
  // Activity restores the existing search field when its tab becomes visible.
  useEffect(() => { input.current?.select() }, [])
  const [text, setText] = useState(""),
    [query, setQuery] = useState("")
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 180)
    return () => clearTimeout(timer)
  }, [text])
  const tagsOnly = /^[#＃]/.test(query)
  const keyword = tagsOnly ? query.replace(/^[#＃]+/, "").trim() : query
  const needle = normalizeSearch(keyword)
  const docs = useDocuments({ query: keyword, queryMode: tagsOnly ? "tags" : "textOrTags" }, !!query)
  const history = useQuery(() => repo.searchHistory())
  const recent = useQuery(() => repo.recentBrowsing())
  const libraries = useQuery(() => repo.libraries())
  const matchingLibraries = tagsOnly ? [] : libraries.data?.filter(l => normalizeSearch(l.name).includes(needle)) ?? []
  return (
    <main className="page search-page">
      <PageHeader title="搜索"/>
      <header className="search-header">
      <SearchField aria-label="搜索" fullWidth value={text} onChange={setText}>
        <SearchField.Group>
        <SearchField.SearchIcon><span><Icon name="search" size={16}/></span></SearchField.SearchIcon>
        <SearchField.Input
          ref={input}
          placeholder="搜索笔记、知识库、小记或标签，输入 # 仅搜标签"
        />
        <SearchField.ClearButton aria-label="清除搜索"><Icon name="close" size={14}/></SearchField.ClearButton>
        </SearchField.Group>
      </SearchField></header>
      {!query ? (
        <div className="search-empty-state">
          {!!history.data?.length && (
            <section className="recent-searches">
              <div className="search-section-title">
                <h2>最近搜索</h2>
                <Action onClick={() => void repo.clearSearchHistory().then(changed)}>
                  <Icon name="trash" size={14}/>清除搜索历史
                </Action>
              </div>
              <div className="recent-tags">
                {history.data.map((h) => (
                  <Action key={h.query} onClick={() => setText(h.query)}>
                    {h.query}
                  </Action>
                ))}
              </div>
            </section>
          )}
          <section className="search-suggestions">
            {!!recent.data?.length && (
              <div className="search-section-title">
                <h2>最近浏览</h2>
                <Action onClick={() => void repo.clearRecentBrowsing().then(changed)}>清除</Action>
              </div>
            )}
            {recent.error && <p className="inline-error">{recent.error}</p>}
            {recent.loading && !recent.data && <p className="inline-status">正在加载…</p>}
            {!recent.loading && !recent.error && !recent.data?.length && <EmptyState icon="clock" title="暂无最近浏览" desc="打开笔记或知识库后，会在这里留下记录。" />}
            {recent.data?.map((r) => (
              <Action
                className="recent-view"
                key={r.id}
                onClick={() =>
                  r.kind === "library" ? onLibrary(r.id) : onDocument(r.id)
                }
              >
                <span className="result-icon">
                  <SearchResultIcon id={r.id} kind={r.kind==='library'?'library':r.presentation} cover={r.kind==='library'?libraries.data?.find(library=>library.id===r.id)?.cover:undefined}/>
                </span>
                <span className="recent-view-copy">
                  <strong>{r.title || (r.kind === "document" && r.presentation === "memo" ? "无标题小记" : "无标题笔记")}</strong>
                </span>
                <ListTime value={r.viewedAt}/>
              </Action>
            ))}
          </section>
        </div>
      ) : (
        <section className="search-results">
          {matchingLibraries.map((l) => (
              <Action
                key={l.id}
                className="search-result"
                onClick={() => onLibrary(l.id)}
              >
                <span className="result-icon">
                  <SearchResultIcon id={l.id} kind="library" cover={l.cover}/>
                </span>
                <span className="result-copy">
                  <span className="result-heading">
                    <strong title={l.name}><SearchMatch text={l.name} needle={needle}/></strong>
                    <span>知识库</span>
                  </span>
                  {l.description && <span className="result-snippet"><SearchMatch text={l.description} needle={needle} snippet/></span>}
                </span>
              </Action>
            ))}
          {!!docs.items.length && <VirtualList
            padding={0}
            items={docs.items}
            id={(d) => d.id}
            height={98}
            row={(doc) => {
              const tags = doc.tags.filter(tag => normalizeSearch(tag).includes(needle))
              const textNeedle = tagsOnly ? "" : needle
              const hit = searchSource(doc.content.payload, textNeedle)
              const title = doc.title || (doc.presentation === "memo" ? "无标题小记" : "无标题笔记")
              return <Action
                className="search-result"
                onClick={() => {
                  void repo.recordSearch(query).catch(error => notify(String(error)))
                  openInternal({ documentId: doc.id, blockId: hit.blockId, version: 'draft' })
                }}
              >
                <span className="result-icon">
                  <SearchResultIcon kind={doc.presentation}/>
                </span>
                <span className="result-copy">
                  <span className="result-heading">
                    <strong title={title}>{doc.title ? <SearchMatch text={title} needle={textNeedle}/> : title}</strong>
                    <ListTime value={doc.updatedAt}/>
                  </span>
                  {hit.text && <span className="result-snippet"><SearchMatch text={hit.text} needle={textNeedle} snippet/></span>}
                  {tags.length > 0 && <span className="search-hit-tags">
                    {tags.map(tag => <span key={tag}>#<SearchMatch text={tag} needle={needle}/></span>)}
                  </span>}
                </span>
              </Action>
            }}
          />}
          {docs.hasMore && (
            <Action className="setting-row" onClick={() => void docs.more()}>
              加载更多
            </Action>
          )}
          {docs.error && <p className="inline-error">{docs.error}</p>}
          {libraries.error && <p className="inline-error">{libraries.error}</p>}
          {!docs.loading && !libraries.loading && !docs.error && !libraries.error &&
            !docs.items.length && !matchingLibraries.length && (
              <EmptyState
                icon="search"
                title="没有找到相关内容"
                desc="换一个关键词试试。"
              />
            )}
        </section>
      )}
    </main>
  )
}
