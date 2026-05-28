import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';

// Retrieve API key from server environment securely
const apiKey = process.env.GEMINI_API_KEY || process.env.NEXT_PUBLIC_GEMINI_API_KEY || "";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { type, text, history, message } = body;

    if (!apiKey) {
      return NextResponse.json(
        { error: "Gemini API key is not configured on the server." }, 
        { status: 500 }
      );
    }

    const genAI = new GoogleGenerativeAI(apiKey);

    // 1. AI Summarizer
    if (type === 'summary') {
      const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
      const prompt = `You are an academic assistant. Please provide a concise, structured summary of the following student notes. Use bullet points and highlight key concepts: \n\n ${text}`;
      const result = await model.generateContent(prompt);
      const responseText = await result.response.text();
      return NextResponse.json({ result: responseText });
    }

    // 2. 3D Flashcard Deck Generator
    if (type === 'flashcards') {
      const model = genAI.getGenerativeModel({ 
        model: "gemini-flash-latest",
        generationConfig: { responseMimeType: "application/json" }
      });
      const prompt = `You are an academic flashcard generator. Given the following study material, generate a set of exactly 6-8 high-quality study flashcards.
      Each flashcard must have a concise 'front' (question/concept/term) and a clear, descriptive 'back' (answer/definition/explanation).
      
      Return ONLY a JSON array of objects with the exact schema:
      [
        { "front": "Question or Term", "back": "Answer or Definition" }
      ]
      
      Study material:
      ${text}`;
      const result = await model.generateContent(prompt);
      const responseText = await result.response.text();
      return NextResponse.json({ result: JSON.parse(responseText) });
    }

    // 3. Practice Exam MCQ Generator
    if (type === 'quiz') {
      const model = genAI.getGenerativeModel({ 
        model: "gemini-flash-latest",
        generationConfig: { responseMimeType: "application/json" }
      });
      const prompt = `You are an academic exam generator. Given the following study material, generate a set of exactly 5 high-quality multiple choice questions (MCQs) to test a student's knowledge.
      Each question must have exactly 4 choices, a correct choice index (0 to 3), and a clear rationale explanation.
      
      Return ONLY a JSON array of objects with the exact schema:
      [
        {
          "question": "Question text here?",
          "choices": ["Choice A", "Choice B", "Choice C", "Choice D"],
          "correctIndex": 0,
          "rationale": "Explanation of why Choice A is correct."
        }
      ]
      
      Study material:
      ${text}`;
      const result = await model.generateContent(prompt);
      const responseText = await result.response.text();
      return NextResponse.json({ result: JSON.parse(responseText) });
    }

    // 4. Exam Blueprint Analysis
    if (type === 'blueprint') {
      const model = genAI.getGenerativeModel({ 
        model: "gemini-flash-latest",
        generationConfig: { responseMimeType: "application/json" }
      });
      const { syllabusText, pyqText } = body;
      const prompt = `You are an academic exam blueprint engineer. Given a Course Syllabus and a set of Previous Year Questions (PYQs), perform a detailed comparative mapping.
      1. Identify units or chapters of the syllabus.
      2. Map the PYQs to these units and calculate the frequency (how many times questions from this unit were asked).
      3. Group chapters into priority tiers: "MUST STUDY" (frequency >= 3 or highly critical), "RECOMMENDED" (frequency 1-2), and "SUPPLEMENTARY" (frequency 0).
      4. Estimate the expected marks weightage percentage for each chapter/unit (make sure the sum matches 100%).
      5. Formulate exactly 3-4 high-probability predicted questions with detailed model answers for the highest priority units.
      
      Return ONLY a JSON object with the exact schema:
      {
        "subject": "Subject Name",
        "units": [
          {
            "unitNumber": 1,
            "title": "Unit Title or Chapter Name",
            "priority": "MUST STUDY" | "RECOMMENDED" | "SUPPLEMENTARY",
            "frequencyCount": 5,
            "estimatedWeightage": 35,
            "keyFocusConcepts": ["Concept A", "Concept B"]
          }
        ],
        "predictions": [
          {
            "id": "pred_1",
            "question": "Predicted exam question text?",
            "estimatedMarks": 10,
            "unit": "Unit Title or Number",
            "modelAnswer": "Detailed step-by-step master solution explaining key points needed to score full marks."
          }
        ],
        "markingSchemeInsights": [
          "Insight 1 (e.g. Chapter 1 focus is heavily on long-form derivation)",
          "Insight 2 (e.g. MCQs are mostly from unit 3)"
        ]
      }
      
      Syllabus Material:
      ${syllabusText}
      
      Previous Year Questions (PYQs):
      ${pyqText}`;
      const result = await model.generateContent(prompt);
      const responseText = await result.response.text();
      return NextResponse.json({ result: JSON.parse(responseText) });
    }

    // 5. Chat Group Summary (Catch Up)
    if (type === 'catch-up') {
      const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
      const prompt = `You are a study group summary bot. Given the following chat log between students in their study circle, provide a concise, high-impact 5-second bulleted summary (exactly 3-4 bullet points) to help a student "catch up" on the revision discussion and any files/notes shared. Use bold text for key keywords.
      
      Study chat logs:
      ${text}`;
      const result = await model.generateContent(prompt);
      const responseText = await result.response.text();
      return NextResponse.json({ result: responseText });
    }

    // 6. Grounded AI Tutor / Chat
    if (type === 'chat') {
      const { systemInstruction } = body;
      const model = genAI.getGenerativeModel({
        model: "gemini-flash-latest",
        systemInstruction: systemInstruction
      });

      const formattedHistory = (history || []).map((m: any) => ({
        role: m.role === 'model' ? 'model' as const : 'user' as const,
        parts: [{ text: m.text }]
      }));

      const chatSession = model.startChat({
        history: formattedHistory,
        generationConfig: { maxOutputTokens: 1000 }
      });

      const result = await chatSession.sendMessage(message);
      const responseText = await result.response.text();
      return NextResponse.json({ result: responseText });
    }

    // 7. Academic Study Planner
    if (type === 'planner') {
      const model = genAI.getGenerativeModel({ 
        model: "gemini-flash-latest",
        generationConfig: { responseMimeType: "application/json" }
      });
      const { subject, daysRemaining, branch, semester } = body;
      const prompt = `You are an academic study scheduler. Create a day-by-day revision study plan for the subject "${subject}" which is in the "${branch}" curriculum for semester "${semester}".
      There are exactly ${daysRemaining} days remaining until the exam. Please distribute standard course topics, revision tasks, and practice exercises evenly across these ${daysRemaining} days.
      
      Each day must have a daily 'title' (focus topic) and a list of 'tasks' (specific actionable study/practice items for that day).
      
      Return ONLY a JSON array of objects with the exact schema:
      [
        {
          "day": 1,
          "title": "Day 1 focus area",
          "tasks": ["Read Chapter 1", "Solve 5 practice equations", "Review flashcards"]
        }
      ]`;
      const result = await model.generateContent(prompt);
      const responseText = await result.response.text();
      return NextResponse.json({ result: JSON.parse(responseText) });
    }

    // 8. AI Multimodal OCR Ingest
    if (type === 'ocr') {
      const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
      const { base64Data, mimeType } = body;
      const result = await model.generateContent([
        {
          inlineData: {
            data: base64Data,
            mimeType: mimeType
          }
        },
        "You are an expert document OCR and text extraction engine. Extract the entire text contents from this file perfectly, maintaining paragraph structures, mathematical formulas, code blocks, and syllabus headers. Do not summarize or add commentary. Just return the raw extracted text."
      ]);
      const responseText = await result.response.text();
      return NextResponse.json({ result: responseText });
    }

    return NextResponse.json({ error: "Invalid generation type requested." }, { status: 400 });
  } catch (error: any) {
    console.error("API Route AI Generation error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to process AI generation request." }, 
      { status: 500 }
    );
  }
}
