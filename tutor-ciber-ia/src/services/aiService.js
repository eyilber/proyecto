import { GoogleGenAI } from '@google/genai';

const PRIMARY_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
const FALLBACK_MODEL = PRIMARY_MODEL === 'gemini-4-neon' ? 'gemini-4-hydrogen' : 'gemini-4-neon';
const RETRYABLE_STATUSES = new Set([429, 503, 504]);
const REQUEST_TIMEOUT_MS = 15000;

function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Falta GEMINI_API_KEY en las variables de entorno.');
  }
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getStatusCode(error) {
  return error?.status || error?.response?.status || null;
}

function buildContents(history = [], userMessage) {
  const formattedHistory = history.map((item) => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: item.content }]
  }));

  return [
    ...formattedHistory,
    {
      role: 'user',
      parts: [{ text: userMessage }]
    }
  ];
}

async function callModel(ai, model, contents, systemPrompt) {
  const inicio = Date.now();
  console.log(`[AI] Enviando petición a modelo: ${model}`);

  try {
    const response = await ai.models.generateContent(
      {
        model,
        contents,
        config: {
          systemInstruction: systemPrompt,
          temperature: 0.4,
          maxOutputTokens: 800
        }
      },
      { timeout: REQUEST_TIMEOUT_MS }
    );

    console.log(`[AI] Respuesta recibida de ${model} en ${Date.now() - inicio}ms`);

    if (!response?.text) {
      throw new Error('La API devolvió una respuesta vacía.');
    }

    return response.text;
  } catch (error) {
    const elapsed = Date.now() - inicio;
    const status = getStatusCode(error);
    console.error(`[AI] Fallo en ${model} tras ${elapsed}ms | status=${status ?? 'N/A'}`);
    throw error;
  }
}

export async function generateTutorReply({ systemPrompt, history = [], userMessage }) {
  const ai = getClient();
  const contents = buildContents(history, userMessage);
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL].filter(
    (model, index, arr) => Boolean(model) && arr.indexOf(model) === index
  );

  let lastError = null;

  for (let i = 0; i < modelsToTry.length; i++) {
    const currentModel = modelsToTry[i];

    try {
      return await callModel(ai, currentModel, contents, systemPrompt);
    } catch (error) {
      lastError = error;
      const status = getStatusCode(error);
      const isRetryable = status !== null && RETRYABLE_STATUSES.has(status);
      const hasNextModel = i < modelsToTry.length - 1;

      if (!isRetryable || !hasNextModel) {
        throw error;
      }

      console.warn(`[AI] ${currentModel} devolvió ${status}. Probando fallback en ${modelsToTry[i + 1]} en 1000ms...`);
      await sleep(1000);
    }
  }

  throw lastError;
}