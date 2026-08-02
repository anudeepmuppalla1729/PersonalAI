import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';

const doc = new PDFDocument();
const filePath = path.resolve(process.cwd(), '../document.pdf');
doc.pipe(fs.createWriteStream(filePath));
doc.fontSize(25).text('What is RAG?', 100, 100);
doc.fontSize(12).text('\nRAG stands for Retrieval-Augmented Generation. It is a technique that enhances the capabilities of a Large Language Model (LLM) by retrieving relevant information from an external knowledge base and providing it to the LLM as context before generating a response. This helps reduce hallucinations and allows the model to answer questions about private or up-to-date information.', 100, 150);
doc.fontSize(12).text('\nIn this architecture, documents are chunked and stored in a vector database. When a user asks a question, the system searches for similar chunks using embeddings, retrieves the top results, and passes them to the AI.', 100, 250);
doc.end();
console.log('PDF generated at ' + filePath);
