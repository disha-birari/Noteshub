import { db } from './firebase';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';

export interface CachedProfile {
  branch: string;
  semester: string;
}

export interface UserStudyStats {
  streak: number;
  lastActive: string;
  totalQuizzes: number;
  blueprintsCount: number;
}

export interface Unit {
  id: string;
  name: string;
  confidence: number; // 0 to 100
  quizzesTaken: number;
  bestQuizScore: number; // 0 to 5
  blueprintsGenerated: number;
  notesReviewed: boolean;
  flashcardsReviewed: boolean;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  progress: number; // Average of unit confidence
  units: Unit[];
}

export interface BranchCurriculum {
  [semester: string]: Subject[];
}

export interface CurriculumDatabase {
  [branch: string]: BranchCurriculum;
}

// Generate 5 default units for any subject name
const generateDefaultUnits = (subjectName: string, subjectId: string): Unit[] => {
  const defaultUnitNames = [
    "Introduction and Core Foundations",
    "Key Principles and Architectural Design",
    "Advanced Methodologies and Analysis",
    "Practical Implementations and Case Studies",
    "Future Trends, Standards and Ethics"
  ];
  return defaultUnitNames.map((name, index) => ({
    id: `${subjectId}_unit_${index + 1}`,
    name: `Unit ${index + 1}: ${name}`,
    confidence: 0,
    quizzesTaken: 0,
    bestQuizScore: 0,
    blueprintsGenerated: 0,
    notesReviewed: false,
    flashcardsReviewed: false
  }));
};

export const DEFAULT_CURRICULUM: CurriculumDatabase = {
  cse: {
    "1": [
      { id: "cse_1_math", name: "Engineering Mathematics I", code: "MAS101", progress: 0, units: [] },
      { id: "cse_1_prog", name: "Computer Programming in C", code: "CSE101", progress: 0, units: [] },
      { id: "cse_1_phys", name: "Engineering Physics", code: "PHY101", progress: 0, units: [] },
      { id: "cse_1_electrical", name: "Basic Electrical Engineering", code: "ELE101", progress: 0, units: [] }
    ],
    "2": [
      { id: "cse_2_math", name: "Engineering Mathematics II", code: "MAS102", progress: 0, units: [] },
      { id: "cse_2_ds", name: "Data Structures & Algorithms", code: "CSE102", progress: 0, units: [] },
      { id: "cse_2_chem", name: "Engineering Chemistry", code: "CHM101", progress: 0, units: [] },
      { id: "cse_2_electronics", name: "Basic Electronics", code: "ECE101", progress: 0, units: [] }
    ],
    "3": [
      { id: "cse_3_discrete", name: "Discrete Mathematics", code: "MAS201", progress: 0, units: [] },
      { id: "cse_3_oop", name: "Object Oriented Programming (Java)", code: "CSE201", progress: 0, units: [] },
      { id: "cse_3_dld", name: "Digital Logic Design", code: "ECE201", progress: 0, units: [] },
      { id: "cse_3_co", name: "Computer Organization & Architecture", code: "CSE202", progress: 0, units: [] }
    ],
    "4": [
      { id: "cse_4_algo", name: "Design & Analysis of Algorithms", code: "CSE203", progress: 0, units: [] },
      { id: "cse_4_os", name: "Operating Systems", code: "CSE204", progress: 0, units: [] },
      { id: "cse_4_dbms", name: "Database Management Systems", code: "CSE205", progress: 0, units: [] },
      { id: "cse_4_toc", name: "Formal Languages & Automata Theory", code: "CSE206", progress: 0, units: [] }
    ],
    "5": [
      { id: "cse_5_networks", name: "Computer Networks", code: "CSE301", progress: 0, units: [] },
      { id: "cse_5_se", name: "Software Engineering", code: "CSE302", progress: 0, units: [] },
      { id: "cse_5_mp", name: "Microprocessors & Interface", code: "ECE301", progress: 0, units: [] },
      { id: "cse_5_cd", name: "Compiler Design", code: "CSE303", progress: 0, units: [] }
    ],
    "6": [
      { id: "cse_6_ai", name: "Artificial Intelligence", code: "CSE304", progress: 0, units: [] },
      { id: "cse_6_web", name: "Web Technologies", code: "CSE305", progress: 0, units: [] },
      { id: "cse_6_cnns", name: "Neural Networks & Deep Learning", code: "CSE306", progress: 0, units: [] },
      { id: "cse_6_testing", name: "Software Testing & QA", code: "CSE307", progress: 0, units: [] }
    ],
    "7": [
      { id: "cse_7_cloud", name: "Cloud Computing & Systems", code: "CSE401", progress: 0, units: [] },
      { id: "cse_7_security", name: "Cryptography & Network Security", code: "CSE402", progress: 0, units: [] },
      { id: "cse_7_ml", name: "Machine Learning", code: "CSE403", progress: 0, units: [] },
      { id: "cse_7_distributed", name: "Distributed Systems", code: "CSE404", progress: 0, units: [] }
    ],
    "8": [
      { id: "cse_8_bigdata", name: "Big Data Analytics", code: "CSE405", progress: 0, units: [] },
      { id: "cse_8_cyber", name: "Cyber Security & Forensic Laws", code: "CSE406", progress: 0, units: [] },
      { id: "cse_8_capstone", name: "Major Project Phase II", code: "CSE407", progress: 0, units: [] }
    ]
  },
  ee: {
    "1": [
      { id: "ee_1_math", name: "Engineering Mathematics I", code: "MAS101", progress: 0, units: [] },
      { id: "ee_1_prog", name: "Computer Programming in C", code: "CSE101", progress: 0, units: [] },
      { id: "ee_1_phys", name: "Engineering Physics", code: "PHY101", progress: 0, units: [] },
      { id: "ee_1_electrical", name: "Basic Electrical Engineering", code: "ELE101", progress: 0, units: [] }
    ],
    "2": [
      { id: "ee_2_math", name: "Engineering Mathematics II", code: "MAS102", progress: 0, units: [] },
      { id: "ee_2_chem", name: "Engineering Chemistry", code: "CHM101", progress: 0, units: [] },
      { id: "ee_2_graphics", name: "Engineering Graphics", code: "ME101", progress: 0, units: [] },
      { id: "ee_2_electronics", name: "Basic Electronics", code: "ECE101", progress: 0, units: [] }
    ],
    "3": [
      { id: "ee_3_circuits", name: "Circuit Theory & Networks", code: "EE201", progress: 0, units: [] },
      { id: "ee_3_machines1", name: "Electrical Machines I", code: "EE202", progress: 0, units: [] },
      { id: "ee_3_analog", name: "Analog Electronics", code: "ECE202", progress: 0, units: [] },
      { id: "ee_3_em", name: "Electromagnetic Field Theory", code: "EE203", progress: 0, units: [] }
    ],
    "4": [
      { id: "ee_4_machines2", name: "Electrical Machines II", code: "EE204", progress: 0, units: [] },
      { id: "ee_4_power1", name: "Power Systems I", code: "EE205", progress: 0, units: [] },
      { id: "ee_4_control", name: "Control Systems", code: "EE206", progress: 0, units: [] },
      { id: "ee_4_digital", name: "Digital Electronics", code: "ECE203", progress: 0, units: [] }
    ],
    "5": [
      { id: "ee_5_power2", name: "Power Systems II", code: "EE301", progress: 0, units: [] },
      { id: "ee_5_pe", name: "Power Electronics", code: "EE302", progress: 0, units: [] },
      { id: "ee_5_micro", name: "Microprocessors & Systems", code: "ECE302", progress: 0, units: [] },
      { id: "ee_5_meas", name: "Electrical Measurements & Instrumentation", code: "EE303", progress: 0, units: [] }
    ],
    "6": [
      { id: "ee_6_switch", name: "Switchgear & Protection", code: "EE304", progress: 0, units: [] },
      { id: "ee_6_drives", name: "Electrical Drives", code: "EE305", progress: 0, units: [] },
      { id: "ee_6_signals", name: "Signals & Systems", code: "EE306", progress: 0, units: [] },
      { id: "ee_6_renew", name: "Renewable Energy Sources", code: "EE307", progress: 0, units: [] }
    ],
    "7": [
      { id: "ee_7_hv", name: "High Voltage Engineering", code: "EE401", progress: 0, units: [] },
      { id: "ee_7_util", name: "Utilisation of Electrical Energy", code: "EE402", progress: 0, units: [] },
      { id: "ee_7_dsp", name: "Digital Signal Processing", code: "EE403", progress: 0, units: [] },
      { id: "ee_7_smart", name: "Smart Grid Systems", code: "EE404", progress: 0, units: [] }
    ],
    "8": [
      { id: "ee_8_psoc", name: "Power System Operation & Control", code: "EE405", progress: 0, units: [] },
      { id: "ee_8_industrial", name: "Industrial Electrical Systems", code: "EE406", progress: 0, units: [] },
      { id: "ee_8_project", name: "Major Project & Seminar", code: "EE407", progress: 0, units: [] }
    ]
  },
  me: {
    "1": [
      { id: "me_1_math", name: "Engineering Mathematics I", code: "MAS101", progress: 0, units: [] },
      { id: "me_1_prog", name: "Computer Programming in C", code: "CSE101", progress: 0, units: [] },
      { id: "me_1_phys", name: "Engineering Physics", code: "PHY101", progress: 0, units: [] },
      { id: "me_1_electrical", name: "Basic Electrical Engineering", code: "ELE101", progress: 0, units: [] }
    ],
    "2": [
      { id: "me_2_math", name: "Engineering Mathematics II", code: "MAS102", progress: 0, units: [] },
      { id: "me_2_chem", name: "Engineering Chemistry", code: "CHM101", progress: 0, units: [] },
      { id: "me_2_graphics", name: "Engineering Graphics & Drawing", code: "ME101", progress: 0, units: [] },
      { id: "me_2_mechanics", name: "Engineering Mechanics", code: "ME102", progress: 0, units: [] }
    ],
    "3": [
      { id: "me_3_thermo", name: "Thermodynamics", code: "ME201", progress: 0, units: [] },
      { id: "me_3_som", name: "Strength of Materials", code: "ME202", progress: 0, units: [] },
      { id: "me_3_fluid", name: "Fluid Mechanics", code: "ME203", progress: 0, units: [] },
      { id: "me_3_material", name: "Material Science & Metallurgy", code: "ME204", progress: 0, units: [] }
    ],
    "4": [
      { id: "me_4_applied_thermo", name: "Applied Thermodynamics", code: "ME205", progress: 0, units: [] },
      { id: "me_4_tom", name: "Theory of Machines", code: "ME206", progress: 0, units: [] },
      { id: "me_4_fluid_mach", name: "Fluid Machinery", code: "ME207", progress: 0, units: [] },
      { id: "me_4_mfg_tech", name: "Manufacturing Technology", code: "ME208", progress: 0, units: [] }
    ],
    "5": [
      { id: "me_5_hmt", name: "Heat & Mass Transfer", code: "ME301", progress: 0, units: [] },
      { id: "me_5_design1", name: "Design of Machine Elements", code: "ME302", progress: 0, units: [] },
      { id: "me_5_dom", name: "Dynamics of Machinery", code: "ME303", progress: 0, units: [] },
      { id: "me_5_metrology", name: "Metrology & Quality Control", code: "ME304", progress: 0, units: [] }
    ],
    "6": [
      { id: "me_6_rac", name: "Refrigeration & Air Conditioning", code: "ME305", progress: 0, units: [] },
      { id: "me_6_cadcam", name: "CAD/CAM", code: "ME306", progress: 0, units: [] },
      { id: "me_6_vibrations", name: "Mechanical Vibrations", code: "ME307", progress: 0, units: [] },
      { id: "me_6_or", name: "Operations Research", code: "ME308", progress: 0, units: [] }
    ],
    "7": [
      { id: "me_7_auto", name: "Automobile Engineering", code: "ME401", progress: 0, units: [] },
      { id: "me_7_fea", name: "Finite Element Analysis", code: "ME402", progress: 0, units: [] },
      { id: "me_7_mechatronics", name: "Mechatronics Systems", code: "ME403", progress: 0, units: [] },
      { id: "me_7_powerplant", name: "Power Plant Engineering", code: "ME404", progress: 0, units: [] }
    ],
    "8": [
      { id: "me_8_ie", name: "Industrial Engineering", code: "ME405", progress: 0, units: [] },
      { id: "me_8_scm", name: "Supply Chain Management", code: "ME406", progress: 0, units: [] },
      { id: "me_8_project", name: "Capstone Project Phase II", code: "ME407", progress: 0, units: [] }
    ]
  },
  civil: {
    "1": [
      { id: "cv_1_math", name: "Engineering Mathematics I", code: "MAS101", progress: 0, units: [] },
      { id: "cv_1_prog", name: "Computer Programming in C", code: "CSE101", progress: 0, units: [] },
      { id: "cv_1_phys", name: "Engineering Physics", code: "PHY101", progress: 0, units: [] },
      { id: "cv_1_electrical", name: "Basic Electrical Engineering", code: "ELE101", progress: 0, units: [] }
    ],
    "2": [
      { id: "cv_2_math", name: "Engineering Mathematics II", code: "MAS102", progress: 0, units: [] },
      { id: "cv_2_chem", name: "Engineering Chemistry", code: "CHM101", progress: 0, units: [] },
      { id: "cv_2_graphics", name: "Engineering Graphics & Drawing", code: "ME101", progress: 0, units: [] },
      { id: "cv_2_mechanics", name: "Engineering Mechanics", code: "ME102", progress: 0, units: [] }
    ],
    "3": [
      { id: "cv_3_survey", name: "Surveying", code: "CV201", progress: 0, units: [] },
      { id: "cv_3_solid", name: "Solid Mechanics", code: "CV202", progress: 0, units: [] },
      { id: "cv_3_fluid", name: "Fluid Mechanics", code: "CV203", progress: 0, units: [] },
      { id: "cv_3_geology", name: "Engineering Geology", code: "CV204", progress: 0, units: [] }
    ],
    "4": [
      { id: "cv_4_structural1", name: "Structural Analysis I", code: "CV205", progress: 0, units: [] },
      { id: "cv_4_concrete", name: "Concrete Technology", code: "CV206", progress: 0, units: [] },
      { id: "cv_4_water", name: "Water Resources Engineering", code: "CV207", progress: 0, units: [] },
      { id: "cv_4_soil", name: "Soil Mechanics", code: "CV208", progress: 0, units: [] }
    ],
    "5": [
      { id: "cv_5_structural2", name: "Structural Analysis II", code: "CV301", progress: 0, units: [] },
      { id: "cv_5_rcd", name: "Design of RC Structures", code: "CV302", progress: 0, units: [] },
      { id: "cv_5_trans1", name: "Transportation Engineering I", code: "CV303", progress: 0, units: [] },
      { id: "cv_5_env1", name: "Environmental Engineering I", code: "CV304", progress: 0, units: [] }
    ],
    "6": [
      { id: "cv_6_steel", name: "Design of Steel Structures", code: "CV305", progress: 0, units: [] },
      { id: "cv_6_foundation", name: "Foundation Engineering", code: "CV306", progress: 0, units: [] },
      { id: "cv_6_trans2", name: "Transportation Engineering II", code: "CV307", progress: 0, units: [] },
      { id: "cv_6_env2", name: "Environmental Engineering II", code: "CV308", progress: 0, units: [] }
    ],
    "7": [
      { id: "cv_7_estimation", name: "Estimation & Costing", code: "CV401", progress: 0, units: [] },
      { id: "cv_7_const_mgmt", name: "Construction Management", code: "CV402", progress: 0, units: [] },
      { id: "cv_7_irrigation", name: "Hydrology & Irrigation", code: "CV403", progress: 0, units: [] },
      { id: "cv_7_prestressed", name: "Prestressed Concrete", code: "CV404", progress: 0, units: [] }
    ],
    "8": [
      { id: "cv_8_earthquake", name: "Earthquake Resistant Design", code: "CV405", progress: 0, units: [] },
      { id: "cv_8_pavement", name: "Pavement Design", code: "CV406", progress: 0, units: [] },
      { id: "cv_8_project", name: "Major Project Work", code: "CV407", progress: 0, units: [] }
    ]
  },
  chemical: {
    "1": [
      { id: "ch_1_math", name: "Engineering Mathematics I", code: "MAS101", progress: 0, units: [] },
      { id: "ch_1_prog", name: "Computer Programming in C", code: "CSE101", progress: 0, units: [] },
      { id: "ch_1_phys", name: "Engineering Physics", code: "PHY101", progress: 0, units: [] },
      { id: "ch_1_electrical", name: "Basic Electrical Engineering", code: "ELE101", progress: 0, units: [] }
    ],
    "2": [
      { id: "ch_2_math", name: "Engineering Mathematics II", code: "MAS102", progress: 0, units: [] },
      { id: "ch_2_chem", name: "Engineering Chemistry", code: "CHM101", progress: 0, units: [] },
      { id: "ch_2_graphics", name: "Engineering Graphics", code: "ME101", progress: 0, units: [] },
      { id: "ch_2_mechanics", name: "Engineering Mechanics", code: "ME102", progress: 0, units: [] }
    ],
    "3": [
      { id: "ch_3_calculations", name: "Chemical Process Calculations", code: "CH201", progress: 0, units: [] },
      { id: "ch_3_fluid", name: "Fluid Flow Operations", code: "CH202", progress: 0, units: [] },
      { id: "ch_3_mechanical", name: "Mechanical Operations", code: "CH203", progress: 0, units: [] },
      { id: "ch_3_physical", name: "Physical Chemistry", code: "CHM201", progress: 0, units: [] }
    ],
    "4": [
      { id: "ch_4_heat", name: "Heat Transfer Operations", code: "CH204", progress: 0, units: [] },
      { id: "ch_4_thermo1", name: "Chemical Engineering Thermodynamics I", code: "CH205", progress: 0, units: [] },
      { id: "ch_4_instrument", name: "Process Instrumentation", code: "CH206", progress: 0, units: [] },
      { id: "ch_4_organic", name: "Organic Chemistry", code: "CHM202", progress: 0, units: [] }
    ],
    "5": [
      { id: "ch_5_mass1", name: "Mass Transfer Operations I", code: "CH301", progress: 0, units: [] },
      { id: "ch_5_cre1", name: "Chemical Reaction Engineering I", code: "CH302", progress: 0, units: [] },
      { id: "ch_5_thermo2", name: "Chemical Engineering Thermodynamics II", code: "CH303", progress: 0, units: [] },
      { id: "ch_5_materials", name: "Material Science", code: "ME309", progress: 0, units: [] }
    ],
    "6": [
      { id: "ch_6_mass2", name: "Mass Transfer Operations II", code: "CH304", progress: 0, units: [] },
      { id: "ch_6_cre2", name: "Chemical Reaction Engineering II", code: "CH305", progress: 0, units: [] },
      { id: "ch_6_dynamics", name: "Process Dynamics & Control", code: "CH306", progress: 0, units: [] },
      { id: "ch_6_design", name: "Plant Design & Economics", code: "CH307", progress: 0, units: [] }
    ],
    "7": [
      { id: "ch_7_transport", name: "Transport Phenomena", code: "CH401", progress: 0, units: [] },
      { id: "ch_7_simulation", name: "Process Simulation", code: "CH402", progress: 0, units: [] },
      { id: "ch_7_pollution", name: "Environmental Pollution Control", code: "CH403", progress: 0, units: [] },
      { id: "ch_7_safety", name: "Safety & Hazard Management", code: "CH404", progress: 0, units: [] }
    ],
    "8": [
      { id: "ch_8_petro", name: "Petrochemical Technology", code: "CH405", progress: 0, units: [] },
      { id: "ch_8_polymer", name: "Polymer Technology", code: "CH406", progress: 0, units: [] },
      { id: "ch_8_project", name: "Major Project & Seminar", code: "CH407", progress: 0, units: [] }
    ]
  }
};

// Local storage cache key helper (used strictly as an offline warm cache alongside Firestore)
const getStorageKey = (userId: string, branch: string, semester: string) => {
  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  return `curriculum_progress_${userId}_${normBranch}_${normSem}`;
};

const getCurriculumDocId = (branch: string, semester: string) => {
  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  return `${normBranch}_${normSem}`;
};

const buildDefaultSubjects = (branch: string, semester: string): Subject[] => {
  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  const branchData = DEFAULT_CURRICULUM[normBranch] || DEFAULT_CURRICULUM.cse;
  const subjects = branchData[normSem] || branchData["1"] || [];

  return subjects
    .map((subject) => ({
      ...subject,
      progress: 0,
      units: generateDefaultUnits(subject.name, subject.id),
    }))
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
};

const normalizeSubjects = (subjects: Subject[]): Subject[] => {
  return subjects
    .map((subject) => {
      const units =
        subject.units && subject.units.length > 0
          ? subject.units
          : generateDefaultUnits(subject.name, subject.id);
      const totalConfidence = units.reduce((sum, u) => sum + (u.confidence || 0), 0);
      const progress = units.length > 0 ? Math.round(totalConfidence / units.length) : 0;
      return {
        ...subject,
        units,
        progress,
      };
    })
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
};

/**
 * Loads curriculum progress from warm local cache synchronously when needed.
 */
export const getCurriculumProgress = (userId: string, branch: string, semester: string): Subject[] => {
  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  if (typeof window === 'undefined') return buildDefaultSubjects(normBranch, normSem);

  const storageKey = getStorageKey(userId, normBranch, normSem);

  try {
    const cachedData = localStorage.getItem(storageKey);
    if (cachedData) {
      const parsed = JSON.parse(cachedData) as Subject[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return normalizeSubjects(parsed);
      }
    }
  } catch (error) {
    console.error("Error reading cached curriculum progress:", error);
  }

  return buildDefaultSubjects(normBranch, normSem);
};

/**
 * Subscribes to live Firestore curriculum progress for a user's branch & semester.
 * Syncs across all devices in real time and automatically seeds/migrates initial data.
 */
export const subscribeCurriculumProgress = (
  userId: string,
  branch: string,
  semester: string,
  onChange: (subjects: Subject[]) => void
): (() => void) => {
  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  const docId = getCurriculumDocId(normBranch, normSem);
  const progressRef = doc(db, 'users', userId, 'curriculumProgress', docId);
  const storageKey = getStorageKey(userId, normBranch, normSem);

  return onSnapshot(
    progressRef,
    async (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        const rawSubjects = Array.isArray(data?.subjects) ? (data.subjects as Subject[]) : [];
        const verified =
          rawSubjects.length > 0
            ? normalizeSubjects(rawSubjects)
            : buildDefaultSubjects(normBranch, normSem);

        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(storageKey, JSON.stringify(verified));
          } catch {
            // ignore storage quota errors
          }
        }
        onChange(verified);
        return;
      }

      // First-time seed into Firestore (migrating local cache if it has existing progress)
      const initialSubjects = getCurriculumProgress(userId, normBranch, normSem);
      onChange(initialSubjects);
      try {
        await setDoc(progressRef, {
          branch: normBranch,
          semester: normSem,
          subjects: initialSubjects,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.error("Error seeding Firestore curriculum progress:", err);
      }
    },
    (error) => {
      console.error("Error subscribing to curriculum progress:", error);
    }
  );
};

/**
 * Subscribes to live Firestore study stats (streak, quiz count, blueprints count) across devices.
 */
export const subscribeStudyStats = (
  userId: string,
  onChange: (stats: UserStudyStats) => void
): (() => void) => {
  const statsRef = doc(db, 'users', userId, 'studyStats', 'summary');

  return onSnapshot(
    statsRef,
    async (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        const stats: UserStudyStats = {
          streak: Number(data?.streak ?? 0),
          lastActive: String(data?.lastActive ?? ''),
          totalQuizzes: Number(data?.totalQuizzes ?? 0),
          blueprintsCount: Number(data?.blueprintsCount ?? 0),
        };
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`user_study_stats_${userId}`, JSON.stringify(stats));
          } catch {
            // ignore
          }
        }
        onChange(stats);
        return;
      }

      let initialStats: UserStudyStats = {
        streak: 0,
        lastActive: '',
        totalQuizzes: 0,
        blueprintsCount: 0,
      };
      if (typeof window !== 'undefined') {
        try {
          const cached = localStorage.getItem(`user_study_stats_${userId}`);
          if (cached) {
            const parsed = JSON.parse(cached) as Partial<UserStudyStats>;
            initialStats = {
              streak: Number(parsed.streak ?? 0),
              lastActive: String(parsed.lastActive ?? ''),
              totalQuizzes: Number(parsed.totalQuizzes ?? 0),
              blueprintsCount: Number(parsed.blueprintsCount ?? 0),
            };
          }
        } catch {
          // ignore
        }
      }
      onChange(initialStats);
      try {
        await setDoc(statsRef, {
          ...initialStats,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.error("Error initializing study stats in Firestore:", err);
      }
    },
    (error) => {
      console.error("Error subscribing to study stats:", error);
    }
  );
};

/**
 * Recalculates unit confidence based on completed activities:
 * - Notes Reviewed: +20% (max 20%)
 * - Flashcards Reviewed: +20% (max 20%)
 * - Exam Blueprint Generated: +20% (max 20%)
 * - Practice Quiz Score: score (0 to 5) scales up to 40% (i.e., (score / 5) * 40%)
 */
export const calculateUnitConfidence = (unit: Unit): number => {
  const notesScore = unit.notesReviewed ? 20 : 0;
  const flashcardsScore = unit.flashcardsReviewed ? 20 : 0;
  const blueprintScore = unit.blueprintsGenerated > 0 ? 20 : 0;
  const quizScore = (unit.bestQuizScore / 5) * 40;

  const total = notesScore + flashcardsScore + blueprintScore + quizScore;
  return Math.min(100, Math.max(0, Math.round(total)));
};

/**
 * Updates progress metrics for a specific unit in Firestore (and local cache) so it syncs across devices.
 */
export const updateUnitProgress = async (
  userId: string,
  branch: string,
  semester: string,
  subjectId: string,
  unitId: string,
  activityType: 'quiz' | 'blueprint' | 'flashcards' | 'notes',
  quizScore?: number
): Promise<Subject[]> => {
  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  const docId = getCurriculumDocId(normBranch, normSem);
  const progressRef = doc(db, 'users', userId, 'curriculumProgress', docId);
  const storageKey = getStorageKey(userId, normBranch, normSem);

  let currentSubjects = getCurriculumProgress(userId, normBranch, normSem);
  try {
    const snap = await getDoc(progressRef);
    if (snap.exists() && Array.isArray(snap.data()?.subjects) && snap.data().subjects.length > 0) {
      currentSubjects = normalizeSubjects(snap.data().subjects as Subject[]);
    }
  } catch (err) {
    console.error("Error fetching Firestore curriculum progress before update:", err);
  }

  const updatedSubjects = currentSubjects.map((subject) => {
    if (subject.id === subjectId) {
      const updatedUnits = subject.units.map((unit) => {
        if (unit.id === unitId) {
          const updatedUnit = { ...unit };

          if (activityType === 'notes') {
            updatedUnit.notesReviewed = true;
          } else if (activityType === 'flashcards') {
            updatedUnit.flashcardsReviewed = true;
          } else if (activityType === 'blueprint') {
            updatedUnit.blueprintsGenerated += 1;
          } else if (activityType === 'quiz' && quizScore !== undefined) {
            updatedUnit.quizzesTaken += 1;
            if (quizScore > updatedUnit.bestQuizScore) {
              updatedUnit.bestQuizScore = quizScore;
            }
          }

          updatedUnit.confidence = calculateUnitConfidence(updatedUnit);
          return updatedUnit;
        }
        return unit;
      });

      const totalConfidence = updatedUnits.reduce((sum, u) => sum + u.confidence, 0);
      const averageProgress = updatedUnits.length > 0 ? Math.round(totalConfidence / updatedUnits.length) : 0;

      return {
        ...subject,
        units: updatedUnits,
        progress: averageProgress,
      };
    }
    return subject;
  });

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updatedSubjects));
    } catch (error) {
      console.error("Error saving updated curriculum progress cache:", error);
    }
  }

  try {
    await setDoc(
      progressRef,
      {
        branch: normBranch,
        semester: normSem,
        subjects: updatedSubjects,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    console.error("Error saving curriculum progress to Firestore:", error);
  }

  await updateActivityStats(userId, activityType);

  if (activityType === 'quiz' && quizScore !== undefined) {
    const matchedName = updatedSubjects.find((s) => s.id === subjectId)?.name || 'Course Quiz';
    void addDoc(collection(db, 'users', userId, 'activity'), {
      type: 'quiz_result',
      scoreOutOf5: Math.min(5, Math.max(0, quizScore)),
      percent: Math.round((Math.min(5, Math.max(0, quizScore)) / 5) * 100),
      subject: matchedName,
      timestamp: serverTimestamp(),
    }).catch(() => {});
  }

  return updatedSubjects;
};

/**
 * Updates user study streak and totals in Firestore so dashboard stats sync across devices.
 */
export const updateActivityStats = async (
  userId: string,
  activityType?: 'quiz' | 'blueprint' | 'flashcards' | 'notes' | 'focus'
): Promise<void> => {
  const statsRef = doc(db, 'users', userId, 'studyStats', 'summary');
  try {
    const snap = await getDoc(statsRef);
    const existing = snap.exists() ? (snap.data() as Partial<UserStudyStats>) : {};

    const today = new Date().toDateString();
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterday = yesterdayDate.toDateString();

    let streak = Number(existing.streak ?? 0);
    const lastActive = String(existing.lastActive ?? '');

    if (lastActive !== today) {
      if (lastActive === yesterday) {
        streak = Math.max(1, streak + 1);
      } else {
        streak = 1;
      }
    } else if (streak === 0) {
      streak = 1;
    }

    const totalQuizzes =
      Number(existing.totalQuizzes ?? 0) + (activityType === 'quiz' ? 1 : 0);
    const blueprintsCount =
      Number(existing.blueprintsCount ?? 0) + (activityType === 'blueprint' ? 1 : 0);

    const nextStats: UserStudyStats = {
      streak,
      lastActive: today,
      totalQuizzes,
      blueprintsCount,
    };

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(`user_study_stats_${userId}`, JSON.stringify(nextStats));
      } catch {
        // ignore
      }
    }

    await setDoc(
      statsRef,
      {
        ...nextStats,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.error("Error updating activity stats in Firestore:", err);
  }
};

/**
 * Normalizes any quiz or mock-exam score to the 0..5 curriculum scale used on the Dashboard.
 */
export const normalizeQuizScoreOutOf5 = (correct: number, total: number): number => {
  if (total <= 0) return 0;
  return Math.min(5, Math.max(0, Math.round((correct / total) * 5)));
};

/**
 * Records a quiz or mock-exam completion from Workspace or PDF Study Studio into `studyStats`
 * and updates matching `curriculumProgress` subject mastery when a curriculum subject matches.
 */
export const recordExternalQuizProgress = async (
  userId: string,
  correct: number,
  total: number,
  subjectHint?: string
): Promise<void> => {
  const normalizedScore = normalizeQuizScoreOutOf5(correct, total);

  try {
    if (subjectHint?.trim()) {
      const { branch, semester } = await resolveUserProfile(userId);
      const docId = getCurriculumDocId(branch, semester);
      let subjects = getCurriculumProgress(userId, branch, semester);

      try {
        const snap = await getDoc(doc(db, 'users', userId, 'curriculumProgress', docId));
        if (snap.exists() && Array.isArray(snap.data()?.subjects) && snap.data().subjects.length > 0) {
          subjects = normalizeSubjects(snap.data().subjects as Subject[]);
        }
      } catch {
        // Use local fallback if Firestore read fails
      }

      const hintLower = subjectHint.trim().toLowerCase();
      const matchedSubject = subjects.find((s) => {
        const nameLower = s.name.toLowerCase();
        return (
          nameLower === hintLower ||
          nameLower.includes(hintLower) ||
          hintLower.includes(nameLower)
        );
      });

      if (matchedSubject && matchedSubject.units.length > 0) {
        await updateUnitProgress(
          userId,
          branch,
          semester,
          matchedSubject.id,
          matchedSubject.units[0].id,
          'quiz',
          normalizedScore
        );
        return;
      }
    }

    await updateActivityStats(userId, 'quiz');
    void addDoc(collection(db, 'users', userId, 'activity'), {
      type: 'quiz_result',
      scoreOutOf5: normalizedScore,
      percent: Math.round((normalizedScore / 5) * 100),
      subject: subjectHint?.trim() || 'Study Studio Quiz',
      timestamp: serverTimestamp(),
    }).catch(() => {});
  } catch (err) {
    console.error('Error recording external quiz progress:', err);
  }
};

/**
 * Caches user profile locally for synchronous lookups while Firestore profile loads.
 */
export const cacheUserProfile = (userId: string, branch: string, semester: string) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`user_profile_${userId}`, JSON.stringify({ branch, semester }));
  } catch (err) {
    console.error("Error caching profile:", err);
  }
};

/**
 * Gets cached user profile.
 */
export const getCachedUserProfile = (userId: string): CachedProfile => {
  if (typeof window === 'undefined') return { branch: 'cse', semester: '1' };
  try {
    const val = localStorage.getItem(`user_profile_${userId}`);
    if (val) return JSON.parse(val);
  } catch (err) {
    console.error("Error reading cached profile:", err);
  }
  return { branch: 'cse', semester: '1' };
};

/**
 * Resolves user branch & semester from Firestore (syncing local cache) for cross-device accuracy.
 */
export const resolveUserProfile = async (userId: string): Promise<CachedProfile> => {
  try {
    const snap = await getDoc(doc(db, 'users', userId));
    if (snap.exists()) {
      const data = snap.data();
      const profile = {
        branch: String(data?.branch || 'cse').toLowerCase(),
        semester: String(data?.semester || '1'),
      };
      cacheUserProfile(userId, profile.branch, profile.semester);
      return profile;
    }
  } catch (err) {
    console.error("Error resolving user profile from Firestore:", err);
  }
  return getCachedUserProfile(userId);
};

/**
 * Resets curriculum progress in Firestore and local cache.
 */
export const resetCurriculumProgress = async (
  userId: string,
  branch: string,
  semester: string
): Promise<Subject[]> => {
  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  const docId = getCurriculumDocId(normBranch, normSem);
  const progressRef = doc(db, 'users', userId, 'curriculumProgress', docId);
  const storageKey = getStorageKey(userId, normBranch, normSem);
  const freshSubjects = buildDefaultSubjects(normBranch, normSem);

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(freshSubjects));
    } catch (error) {
      console.error("Error resetting curriculum progress cache:", error);
    }
  }

  try {
    await setDoc(progressRef, {
      branch: normBranch,
      semester: normSem,
      subjects: freshSubjects,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.error("Error resetting curriculum progress in Firestore:", error);
  }

  return freshSubjects;
};

/**
 * Adds a custom subject (unlimited subjects supported) to the user's synced Firestore curriculum
 * for the active branch & semester, keeping all subjects strictly sorted alphabetically.
 */
export const addCustomSubjectToCurriculum = async (
  userId: string,
  branch: string,
  semester: string,
  subjectName: string,
  subjectCode?: string
): Promise<Subject[]> => {
  const cleanName = subjectName.trim().replace(/\s+/g, ' ');
  if (!cleanName) {
    throw new Error('Subject name is required.');
  }

  const normBranch = (branch || 'cse').toLowerCase();
  const normSem = semester || '1';
  const docId = getCurriculumDocId(normBranch, normSem);
  const progressRef = doc(db, 'users', userId, 'curriculumProgress', docId);
  const storageKey = getStorageKey(userId, normBranch, normSem);

  let currentSubjects = getCurriculumProgress(userId, normBranch, normSem);
  try {
    const snap = await getDoc(progressRef);
    if (snap.exists() && Array.isArray(snap.data()?.subjects) && snap.data().subjects.length > 0) {
      currentSubjects = normalizeSubjects(snap.data().subjects as Subject[]);
    }
  } catch (err) {
    console.error("Error fetching curriculum before adding subject:", err);
  }

  const normalizedNew = cleanName.toLowerCase();
  if (currentSubjects.some((s) => s.name.trim().toLowerCase() === normalizedNew)) {
    throw new Error(`Subject "${cleanName}" is already in Semester ${normSem}.`);
  }

  const slug = normalizedNew.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'subject';
  const newId = `${normBranch}_${normSem}_custom_${slug}_${Date.now()}`;
  const cleanCode =
    subjectCode?.trim().toUpperCase().slice(0, 12) ||
    `${normBranch.toUpperCase()}${normSem}0${currentSubjects.length + 1}`;

  const newSubject: Subject = {
    id: newId,
    name: cleanName,
    code: cleanCode,
    progress: 0,
    units: generateDefaultUnits(cleanName, newId),
  };

  const updatedSubjects = [...currentSubjects, newSubject].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(updatedSubjects));
    } catch {
      // ignore storage quota errors
    }
  }

  await setDoc(
    progressRef,
    {
      branch: normBranch,
      semester: normSem,
      subjects: updatedSubjects,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  return updatedSubjects;
};
