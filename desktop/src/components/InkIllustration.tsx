const paper = "var(--ink-paper)"
const ink = "currentColor"

function Ground() {
  return <path d="M20 129h11m6 0q80-1 170 0m6 0h8"/>
}

function Spark() {
  return <path fill={paper} d="M0-13Q1-2 11 0 1 1 0 13-1 1-11 0-1-2 0-13Z"/>
}

function CatHead({ asleep = false }: { asleep?: boolean }) {
  return <>
    <path fill={ink} d="M-20-4l-1-18 13 11q8-2 16 0l13-11-1 18c10 25-51 25-40 0Z"/>
    <path d="M-18 4l-13-3m12 7-10 2M18 4l13-3M19 8l10 2"/>
    <path stroke={paper} d="M-18 4l5 1m-5 4 5-1M18 4l-5 1m5 4-5-1M-1 5h2"/>
    <path stroke={paper} strokeWidth="2" d={asleep ? "M-11 1q3 4 6 0m10 0q3 4 6 0" : "M-7 0v3M7 0v3"}/>
  </>
}

function Writing() {
  return <>
    <Ground/>
    <path fill={paper} d="M76 126l-7-94 70-5 19 17 6 79Z"/>
    <path fill={paper} d="M139 27l1 19 18-2Z"/>
    <path d="M83 52l41-3M84 64l58-4M85 76l37-3"/>
    <path fill={ink} d="M89 127q-4-30 25-39 28-5 37 29c18 7 30-2 24-11-6-8-4-15 3-11 18 15 4 39-31 32Z"/>
    <g transform="translate(118 86) rotate(-8)"><CatHead/></g>
    <g transform="translate(-3 -5) rotate(-38 79 99)">
      <path fill={paper} d="M74 53q5-4 10 0v74l-5 13-5-13Z"/>
      <path fill={ink} d="M74 61h6v65h-6Z"/>
      <path d="M74 61h10m-10 66h10m-7 8h4"/>
    </g>
    <path fill={ink} d="M105 104q-22-13-21-1 1 9 19 12"/>
    <path stroke={paper} d="M95 102l-4-2m1 6-4-1m42 6-3 12h9"/>
    <path d="M49 129q6-12 17-9t35 6m81-79v12m-6-6h12"/>
    <g transform="translate(41 43)"><Spark/></g>
  </>
}

function Library() {
  return <>
    <Ground/>
    <path fill={paper} d="M56 126l-9-77q-1-6 6-6h34l12 13h75q6 0 6 6v64Z"/>
    <path fill={ink} d="M90 104q-1-48 37-49 37-1 36 48Z"/>
    <g transform="translate(128 49) rotate(6) scale(1.15)"><CatHead/></g>
    <path fill={paper} d="M68 100l-6-42 31-4 6 42m59 3 7-46 28 5-9 44"/>
    <path d="M70 66l16-2m85-1 14 2"/>
    <path fill={paper} d="M56 128l11-48q1-5 7-5h121q5 0 3 6l-14 47Z"/>
    <path fill={ink} d="M97 73c-9 22 15 24 14 2m32-1c-4 21 19 20 15 0"/>
    <path stroke={paper} d="M100 85v-4m5 5v-4m43 3v-4m5 4v-4"/>
    <rect x="81" y="95" width="28" height="12" rx="3"/>
    <path d="M87 101h15M88 36l-6-8m16 4-2-12m71 15 7-9"/>
  </>
}

function Memo() {
  return <>
    <Ground/>
    <path fill={ink} d="M81 124c-29 7-49-12-36-29 7-9 16-3 10 3-13 14 4 20 25 16Z"/>
    <path fill={paper} d="M108 127l-8-87 73-7 7 88Z"/>
    <path fill={paper} d="M95 118l10-90 85 10-8 69-25 18Z"/>
    <path fill={ink} d="M157 125l3-22 22 4Z"/>
    <path fill={paper} d="M132 19l28 4-3 16-28-4Z"/>
    <path d="M127 55l42 5m-44 9 31 4m-33 9 40 5"/>
    <path fill={ink} d="M73 128q-4-33 21-46 19-6 28 20l4 20q9 0 9 6Z"/>
    <g transform="translate(94 78) rotate(12)"><CatHead/></g>
    <path stroke={paper} d="M91 109q10 3 8 14h6m6-16 4 16h4"/>
    <path d="M52 54q6-11 15-6t-1 8q-7 0 3-11l10-8M195 80l8-4m-11-5 6-8"/>
  </>
}

function History() {
  return <>
    <Ground/>
    <circle cx="146" cy="81" r="47" fill={paper}/>
    <circle cx="146" cy="81" r="40"/>
    <path d="M146 46v5m35 30h-5m-30 35v-5m-35-30h5"/>
    <path strokeWidth="3" d="M146 57v24l18 10"/>
    <circle cx="146" cy="81" r="3" fill={ink}/>
    <path fill={ink} d="M60 124c-18-35 19-62 49-44 18 10 20 30 11 41q-7 12-60 3Z"/>
    <g transform="translate(77 108) rotate(-12)"><CatHead asleep/></g>
    <path fill={ink} d="M117 98c22 37-57 11-69 24q-4 6 6 6h54q27-2 15-27"/>
    <path stroke={paper} d="M58 119c14-4 62 5 59-12m-12-14 5 9"/>
    <path d="M53 67l10-2-8 12 11-2m5-27 13-2-11 16 14-2m2-32 16-3-12 20 17-3"/>
  </>
}

function Search() {
  return <>
    <Ground/>
    <path fill={ink} d="M109 127c-3-20 10-40 32-41 23-1 29 17 30 31 20 8 26-10 18-18-5-6 3-11 8-5 12 13 5 35-23 34Z"/>
    <g transform="translate(135 81) rotate(9) scale(1.14)"><CatHead/></g>
    <path fill={ink} d="M81 94l9 8-29 26q-12 2-10-10Z"/>
    <circle cx="103" cy="70" r="39" fill={paper}/>
    <circle cx="103" cy="70" r="33"/>
    <path fill={ink} d="M86 98q-3-21 16-31l-4-24 18 13 15-2a32 32 0 0 1-45 44Z"/>
    <ellipse cx="121" cy="76" rx="5" ry="7" fill={paper}/>
    <path stroke={paper} d="M94 83l12 3m-9 7 10-2m44 17 1 15h6"/>
    <path d="M76 69q0-14 14-22M51 44l-9-5m17-5-5-9"/>
    <g transform="translate(177 45)"><Spark/></g>
  </>
}

function Conversation() {
  return <>
    <Ground/>
    <path fill={ink} d="M73 125q-5-57 35-61 34-3 39 60Z"/>
    <g transform="translate(102 59) rotate(-6) scale(1.16)"><CatHead/></g>
    <path fill={paper} d="M145 18h46q12 0 12 12v15q0 12-12 12h-31l-16 11 3-11q-14 0-14-12V30q0-12 12-12Z"/>
    <g transform="translate(168 37)"><Spark/></g>
    <path d="M183 28v8m-4-4h8"/>
    <path fill={paper} d="M47 41q-9 0-9 9v10q0 9 9 9h8l10 7-2-9q6-2 6-9v-8q0-9-9-9Z"/>
    <path strokeWidth="3" d="M46 55h.1m7 0h.1m7 0h.1"/>
    <path fill={ink} d="M81 116q-25 12-21-10c1-10-12-9-10 5q3 24 37 13Z"/>
    <path fill={paper} d="M101 123l10-43h78l-11 43Z"/>
    <path fill={ink} d="M71 123h110q0 6-7 6H78q-7 0-7-6Z"/>
    <g transform="translate(145 101) scale(.66)"><Spark/></g>
    <path stroke={paper} d="M92 103l-3 15h9"/>
  </>
}

function EmptyTrash() {
  return <>
    <Ground/>
    <path fill={ink} d="M75 124c-25 12-55-3-42-19 8-10 24 2 14 6-4 2-7-3-8 2q1 10 32 4Z"/>
    <path fill={ink} d="M53 128q-4-22 14-40l-3-18 14 8q6-2 12-1l11-12-1 18q10 14-9 19l3 21q7 0 6 6Z"/>
    <path stroke={paper} d="M71 125q9-12-5-17m19 2 2 17m-8-33 3 1m-6 5 7-2m4-9v2m10-5v2"/>
    <path d="M99 94l9-3m-9 6 7 1"/>
    <g transform="rotate(-33 169 55)">
      <path d="M158 50v-5q0-3 4-3h14q4 0 4 3v5"/>
      <rect x="133" y="50" width="72" height="8" rx="4" fill={paper}/>
      <path fill={ink} d="M137 55h64q0 3-4 3h-56q-4 0-4-3Z"/>
    </g>
    <path fill={paper} d="M112 68l7 53q1 8 8 8h32q7 0 8-8l7-53Z"/>
    <ellipse cx="143" cy="68" rx="34" ry="5" fill={ink}/>
    <path d="M126 83l4 34m13-33v34m17-35-4 34"/>
    <path fill={paper} d="M111 24q1 14 13 15-12 2-13 16-2-14-14-16 12-1 14-15Z"/>
    <path d="M133 17v12m-6-6h12M83 48v10m-5-5h10m106 30v15m-7-8h14"/>
  </>
}

const scenes = { file: Writing, folder: Library, memo: Memo, clock: History, search: Search, ai: Conversation, trash: EmptyTrash }
export type IllustrationScene = keyof typeof scenes

export function InkIllustration({ scene }: { scene: IllustrationScene }) {
  const Drawing = scenes[scene]
  return <svg className="ink-illustration" viewBox="0 0 240 150" fill="none"
    stroke={ink} strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false">
    <Drawing/>
  </svg>
}
