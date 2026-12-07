// Arquivo recebido num upload, já lido em memória. A rota adapta o arquivo do multer para este formato.
export type UploadedFile = {
  originalname: string
  mimetype: string
  size: number
  buffer: Buffer
}
