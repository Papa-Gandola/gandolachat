// Картинки, импортируемые из кода (Vite отдаёт URL)
declare module "*.webp" {
  const src: string;
  export default src;
}
