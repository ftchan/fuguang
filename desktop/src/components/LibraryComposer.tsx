import { useState } from "react"
import { Button } from "@heroui/react"
import { Input } from "./ui/input"
import { PresenceModal } from "./ModalPresence"
import { CoverIconPicker } from "./CoverIconPicker"
import { coverIcons, defaultCoverIcon } from "../services/coverIcons"
import { libraryCover, type BuiltinCoverId } from "@yumo/core/domain/libraryCover.ts"

export function LibraryComposer({ onClose, onSave }: {
  onClose(): void
  onSave(title: string, desc: string, cover: string): void
}) {
  const [name, setName] = useState("")
  const [desc, setDesc] = useState("")
  const [selected, setSelected] = useState<BuiltinCoverId>(defaultCoverIcon.id)
  const icon = coverIcons.find(item => item.id === selected) ?? defaultCoverIcon

  return <PresenceModal open width={680} title="新建知识库" onCancel={onClose} className="library-composer-dialog"
    footer={<>
      <Button variant="secondary" onPress={onClose}>取消</Button>
      <Button variant="primary" isDisabled={!name.trim()}
        onPress={() => onSave(name.trim(), desc.trim(), libraryCover("#FFFFFF", undefined, selected))}>
        创建知识库
      </Button>
    </>}>
    <div className="library-composer-main">
      <div className="library-composer-fields">
        <div className="library-icon-preview"><img data-ink="true" src={icon.src} alt={`封面：${icon.label}`}/></div>
        <label>知识库名称
          <Input autoFocus maxLength={20} placeholder="请输入知识库名称" value={name} onChange={e => setName(e.target.value)}/>
        </label>
        <label>简介（选填）
          <Input maxLength={40} placeholder="添加简介" value={desc} onChange={e => setDesc(e.target.value)}/>
        </label>
      </div>
      <section className="library-composer-icons">
        <div className="cover-icon-label">知识库图标</div>
        <CoverIconPicker value={selected} onChange={setSelected}/>
      </section>
    </div>
  </PresenceModal>
}
