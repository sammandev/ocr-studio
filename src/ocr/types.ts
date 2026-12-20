export type Tier = 'small' | 'medium'
export type Device = 'wasm' | 'webgpu'
export type Layout = 'columns' | 'rows' | 'vertical'
export type Assets = { tier: Tier; version: string; detector: Blob; recognizer: Blob }
export type Line = {
  id: string
  text: string
  quad: [number, number, number, number, number, number, number, number]
  score: number | null
}
export type Result = { model: string; device: Device; width: number; height: number; lines: Line[] }
export type Engine = { recognize(file: File): Promise<Result>; dispose(): Promise<void> }
