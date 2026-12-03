import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  AIPayload,
  ChatHistoryItem,
  NON_STUDY_REFUSAL_MESSAGE,
  buildAIRequestConfig,
  callOpenAICompatibleProvider,
  getErrorMessage,
  isClearlyNonStudyPrompt,
  parseAIJson,
  sanitizeHistory,
} from '@/lib/aiHelpers';

const geminiApiKey = process.env.GEMINI_API_KEY || process.env.NEXT_PUBLIC_GEMINI_API_KEY || '';
const groqApiKey = process.env.GROQ_API_KEY || process.env.NEXT_PUBLIC_GROQ_API_KEY || '';
const openRouterApiKey = process.env.OPENROUTER_API_KEY || process.env.NEXT_PUBLIC_OPENROUTER_API_KEY || '';

async function generateWithGemini(
  prompt: string,
  systemPrompt: string,
  jsonMode: boolean,
  history?: ChatHistoryItem[]
): Promise<string> {
  if (!geminiApiKey) {
    throw new Error('Gemini API key is not configured.');
  }

  const genAI = new GoogleGenerativeAI(geminiApiKey);
  const sanitizedHistory = sanitizeHistory(history);

  if (sanitizedHistory.length > 0) {
    const model = genAI.getGenerativeModel({
      model: 'gemini-2.0-flash',
      systemInstruction: systemPrompt,
    });
    const formattedHistory = sanitizedHistory.map((m) => ({
      role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
      parts: [{ text: m.content }],
    }));
    const chatSession = model.startChat({
      history: formattedHistory,
      generationConfig: { maxOutputTokens: 1500 },
    });
    const result = await chatSession.sendMessage(prompt);
    return result.response.text();
  }

  const model = genAI.getGenerativeModel({
    model: 'gemini-2.0-flash',
    systemInstruction: systemPrompt,
    generationConfig: jsonMode ? { responseMimeType: 'application/json' } : undefined,
  });
  const result = await model.generateContent(prompt);
  return result.response.text();
}

async function generateMultiProvider(
  prompt: string,
  systemPrompt: string,
  jsonMode: boolean,
  history?: ChatHistoryItem[]
): Promise<string> {
  const providers: { name: string; run: () => Promise<string> }[] = [
    {
      name: 'Gemini',
      run: () => generateWithGemini(prompt, systemPrompt, jsonMode, history),
    },
    {
      name: 'Groq (openai/gpt-oss-120b)',
      run: () =>
        callOpenAICompatibleProvider({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: groqApiKey,
          model: 'openai/gpt-oss-120b',
          providerName: 'Groq',
          prompt,
          systemPrompt,
          jsonMode,
          history,
        }),
    },
    {
      name: 'OpenRouter (google/gemini-4-neon)',
      run: () =>
        callOpenAICompatibleProvider({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: openRouterApiKey,
          model: 'google/gemini-4-neon',
          providerName: 'OpenRouter',
          prompt,
          systemPrompt,
          jsonMode: false,
          history,
          maxTokens: 1800,
          extraHeaders: {
            'HTTP-Referer': 'http://localhost:3000',
            'X-Title': 'Study Hub',
          },
        }),
    },
    {
      name: 'OpenRouter Free Fallback',
      run: () =>
        callOpenAICompatibleProvider({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: openRouterApiKey,
          model: 'nvidia/nemotron-3.5-super-vl:free',
          providerName: 'OpenRouter Free',
          prompt,
          systemPrompt,
          jsonMode: false,
          history,
          maxTokens: 1800,
          extraHeaders: {
            'HTTP-Referer': 'http://localhost:3000',
            'X-Title': 'Study Hub',
          },
        }),
    },
  ];

  let lastError: unknown;
  for (const provider of providers) {
    try {
      return await provider.run();
    } catch (err: unknown) {
      lastError = err;
      console.warn(`AI Failover: ${provider.name} failed:`, getErrorMessage(err));
    }
  }

  throw new Error(`AI generation exhausted all providers. Last error: ${getErrorMessage(lastError)}`);
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as AIPayload;

    if (body.type === 'ocr') {
      return NextResponse.json({
        result: 'OCR should now be executed client-side using local WASM parsers for efficiency and privacy.',
      });
    }

    if (body.type === 'chat' && isClearlyNonStudyPrompt(body.message)) {
      return NextResponse.json({ result: NON_STUDY_REFUSAL_MESSAGE });
    }

    const config = buildAIRequestConfig(body);
    const responseText = await generateMultiProvider(
      config.prompt,
      config.systemPrompt,
      config.jsonMode,
      config.history
    );

    const result = config.jsonMode ? parseAIJson(responseText, config.expectArray) : responseText;
    return NextResponse.json({ result });
  } catch (error: unknown) {
    const message = getErrorMessage(error);
    const isBadRequest =
      message.startsWith('Unsupported generation type') ||
      message.includes('is required') ||
      message.includes('are required');

    console.error('API Route AI Generation error:', message);
    return NextResponse.json({ error: message }, { status: isBadRequest ? 400 : 500 });
  }
}
