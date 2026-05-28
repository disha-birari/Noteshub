import { GoogleGenerativeAI, Content } from "@google/generative-ai";

const apiKey = process.env.NEXT_PUBLIC_GEMINI_API_KEY || "";
const genAI = new GoogleGenerativeAI(apiKey);

/**
 * Summarizes a piece of text (like note descriptions or extracted text)
 */
export const summarizeText = async (text: string) => {
  if (!apiKey) throw new Error("Gemini API Key is missing");
  
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
    const prompt = `You are an academic assistant. Please provide a concise, structured summary of the following student notes. Use bullet points and highlight key concepts: \n\n ${text}`;
    
    const result = await model.generateContent(prompt);
    const response = await result.response;
    return response.text();
  } catch (error: any) {
    console.error("Gemini AI Summary Error:", error);
    throw error;
  }
};

/**
 * Chat with the AI about a specific topic
 */
export const chatWithAI = async (history: { role: string; parts: string }[], message: string) => {
  if (!apiKey) throw new Error("Gemini API Key is missing");

  try {
    const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
    
    // Convert history to the format required by GoogleGenerativeAI
    const formattedHistory: Content[] = history.map(item => ({
      role: item.role === 'model' ? 'model' : 'user',
      parts: [{ text: item.parts }]
    }));

    const chat = model.startChat({
      history: formattedHistory,
      generationConfig: {
        maxOutputTokens: 1000,
      },
    });

    const result = await chat.sendMessage(message);
    const response = await result.response;
    return response.text();
  } catch (error: any) {
    console.error("Gemini AI Chat Error:", error);
    throw error;
  }
};

/**
 * Generates flashcards as a JSON array from study text
 */
export const generateFlashcardsFromText = async (text: string) => {
  if (!apiKey) throw new Error("Gemini API Key is missing");
  
  try {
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
    const response = await result.response;
    const jsonText = response.text();
    return JSON.parse(jsonText);
  } catch (error: any) {
    console.error("Gemini Flashcard Generation Error:", error);
    throw error;
  }
};

/**
 * Generates a multiple choice quiz as a JSON array from study text
 */
export const generateQuizFromText = async (text: string) => {
  if (!apiKey) throw new Error("Gemini API Key is missing");
  
  try {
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
    const response = await result.response;
    const jsonText = response.text();
    return JSON.parse(jsonText);
  } catch (error: any) {
    console.error("Gemini Quiz Generation Error:", error);
    throw error;
  }
};

/**
 * Generates a syllabus-based study scheduler as a JSON array from study text/exam details
 */
export const generateStudyPlan = async (subject: string, daysRemaining: number, branch: string, semester: string) => {
  if (!apiKey) throw new Error("Gemini API Key is missing");
  
  try {
    const model = genAI.getGenerativeModel({ 
      model: "gemini-flash-latest",
      generationConfig: { responseMimeType: "application/json" }
    });
    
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
    const response = await result.response;
    const jsonText = response.text();
    return JSON.parse(jsonText);
  } catch (error: any) {
    console.error("Gemini Study Plan Generation Error:", error);
    throw error;
  }
};

/**
 * Maps syllabus topics to previous year questions (PYQs) and generates a detailed exam blueprint JSON structure.
 */
export const generateExamBlueprint = async (syllabusText: string, pyqText: string) => {
  if (!apiKey) throw new Error("Gemini API Key is missing");
  
  try {
    const model = genAI.getGenerativeModel({ 
      model: "gemini-flash-latest",
      generationConfig: { responseMimeType: "application/json" }
    });
    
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
    \${syllabusText}
    
    Previous Year Questions (PYQs):
    \${pyqText}`;
    
    const result = await model.generateContent(prompt);
    const response = await result.response;
    const jsonText = response.text();
    return JSON.parse(jsonText);
  } catch (error: any) {
    console.error("Gemini Exam Blueprint Generation Error:", error);
    throw error;
  }
};

