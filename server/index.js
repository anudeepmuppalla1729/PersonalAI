import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { HumanMessage, AIMessage } from "@langchain/core/messages";
import { ChatPromptTemplate, MessagesPlaceholder } from "@langchain/core/prompts";
import { RunnableSequence } from "@langchain/core/runnables";
import { Document } from "@langchain/core/documents";
import path from 'path';
import multer from 'multer';

// Load .env from root directory
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3001;
const pdfPath = path.resolve(process.cwd(), '../document.pdf');
let vectorStore = null;
const upload = multer({ storage: multer.memoryStorage() });

// Chat history store (simple in-memory array)
let chatHistory = [];

async function initializeRAG() {
    try {
        console.log("Loading PDF from:", pdfPath);
        const loader = new PDFLoader(pdfPath);
        const docs = await loader.load();

        console.log("Splitting text...");
        const splitter = new RecursiveCharacterTextSplitter({
            chunkSize: 1000,
            chunkOverlap: 200,
        });
        const splitDocs = await splitter.splitDocuments(docs);

        console.log("Generating embeddings and creating vector store...");
        const embeddings = new GoogleGenerativeAIEmbeddings({
            model: "gemini-embedding-001",
        });

        vectorStore = await MemoryVectorStore.fromDocuments(splitDocs, embeddings);
        console.log("Vector store initialized successfully.");
    } catch (error) {
        console.error("Error initializing RAG:", error.message);
        console.error("Please ensure document.pdf exists in the root folder.");
    }
}   

// Setup Retrieval Chain
let retrievalChain = null;
let llm = null;

function setupRetrievalChain() {
    llm = new ChatGroq({
        model: "llama-3.3-70b-versatile",
        temperature: 0,
    });

    const retriever = vectorStore.asRetriever({ k: 5 });

    const prompt = ChatPromptTemplate.fromMessages([
        ["system", `You are a helpful assistant that answers questions based on the provided document context.
If the question is about a document or resume, use the context below to answer.
If the context doesn't contain relevant information, say so honestly.

Context:
{context}`],
        new MessagesPlaceholder("chat_history"),
        ["human", "{input}"],
    ]);

    retrievalChain = RunnableSequence.from([
        {
            input: (input) => input.input,
            chat_history: (input) => input.chat_history,
            context: async (input) => {
                const docs = await retriever.invoke(input.input);
                return docs.map(doc => doc.pageContent).join("\n\n---\n\n");
            },
        },
        prompt,
        llm,
        (output) => ({ answer: output.content }),
    ]);
}

// Routes
app.post('/chat', async (req, res) => {
    try {
        const { message } = req.body;

        if (!message) {
            return res.status(400).json({ error: "Message is required" });
        }

        if (!process.env.GROQ_API_KEY || !process.env.GOOGLE_API_KEY) {
            return res.status(500).json({ error: "Missing API keys (GROQ_API_KEY, GOOGLE_API_KEY). Please check .env file." });
        }

        if (!vectorStore) {
            return res.status(500).json({ error: "Document not loaded. Please upload a document first." });
        }

        if (!retrievalChain) {
            setupRetrievalChain();
        }

        const result = await retrievalChain.invoke({
            input: message,
            chat_history: chatHistory,
        });

        // Update chat history
        chatHistory.push(new HumanMessage(message));
        chatHistory.push(new AIMessage(result.answer));

        res.json({ answer: result.answer });
    } catch (error) {
        console.error("Error during chat:", error);
        res.status(500).json({ error: error.message });
    }
});

app.post('/upload', upload.single('document'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "No file uploaded" });
        }

        console.log(`Processing uploaded file: ${req.file.originalname} (size: ${req.file.size} bytes)`);

        // Parse PDF buffer using PDFLoader with Blob
        const blob = new Blob([req.file.buffer], { type: 'application/pdf' });
        const loader = new PDFLoader(blob);
        const docs = await loader.load();

        console.log("Splitting uploaded document text...");
        const splitter = new RecursiveCharacterTextSplitter({
            chunkSize: 1000,
            chunkOverlap: 200,
        });

        const splitDocs = await splitter.splitDocuments(docs);

        console.log("Generating embeddings and updating vector store...");
        const embeddings = new GoogleGenerativeAIEmbeddings({
            model: "gemini-embedding-001",
        });

        vectorStore = await MemoryVectorStore.fromDocuments(splitDocs, embeddings);
        retrievalChain = null; // Reset chain so it uses new vector store
        console.log("Vector store updated successfully with new document.");

        res.json({ status: "Document uploaded and processed successfully", chunks: splitDocs.length });
    } catch (error) {
        console.error("Error processing document:", error);
        res.status(500).json({ error: error.message });
    }
});

app.post('/clear', (req, res) => {
    chatHistory = [];
    res.json({ status: "History cleared" });
});

// Start server
app.listen(PORT, async () => {
    console.log(`Server running on port ${PORT}`);
    if (process.env.GOOGLE_API_KEY) {
        await initializeRAG();
    } else {
        console.log("Waiting for API keys to initialize RAG...");
    }
});
