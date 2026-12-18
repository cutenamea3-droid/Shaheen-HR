/**
 * Shared CV facts — source of truth from the existing `/cv` page.
 * Web portfolio and A4 PDF are separate React surfaces that both read this file.
 *
 * Unverified metrics stay in data for later approval but MUST NOT appear on
 * public web or PDF until the owner confirms (`METRICS_PUBLIC = false`).
 */

export const METRICS_PUBLIC = false;

export const PROFILE = {
  fullName: "Muhammad Yousaf Shahzad",
  shortName: "Yousaf Shahzad",
  brand: "YOUSAF",
  brandAccent: "SHAHZAD",
  monogram: "YS",
  role: "HR, Fleet Compliance & Safety Manager",
  company: "Shaheen Transport LLC",
  location: "Lahore, Pakistan",
  portraitUrl: "/cv/portrait.webp",
  phone: "03196658197",
  phoneHref: "tel:+923196658197",
  email: "yousafranaitx@gmail.com",
  emailHref: "mailto:yousafranaitx@gmail.com",
  tags: ["Human Resources", "Fleet Compliance", "Safety", "Dispatch"] as const,
  summary:
    "Manage human resources, fleet compliance, and driver safety at Shaheen Transport LLC. My work spans recruitment, attendance and payroll reporting, driver and equipment files, safety audits, and fleet expenses. I also build internal dashboards to make these workflows easier to track.",
} as const;

type ExperienceEntry = {
  role: string;
  company: string;
  time: string;
  text: string;
  current: boolean;
  details: readonly { heading?: string; bullets: readonly string[] }[];
};

export const EXPERIENCE: readonly ExperienceEntry[] = [
  {
    role: PROFILE.role,
    company: PROFILE.company,
    time: "May 2026 – Present",
    text: "Lead HR, fleet compliance, and safety as a combined role. Handle urgent operational matters across shifts and support dispatch when needed.",
    current: true,
    details: [
      {
        heading: "Human Resources",
        bullets: [
          "Manage employee attendance and the time clock. Prepare daily, weekly, and monthly attendance and performance reports and follow up on policy violations.",
          "Interview candidates, post vacancies on Indeed, and produce company posts and videos for Facebook and Instagram.",
          "Prepare company-wide payroll worksheets, payslips, employment contracts, experience letters, and other HR documents.",
          "Review monthly office-expense records submitted by Accounting and investigate discrepancies in the supporting documentation.",
        ],
      },
      {
        heading: "Fleet Compliance",
        bullets: [
          "Create profiles for incoming drivers, maintain driver qualification files, and track CDL, medical certificate, and other document renewals.",
          "Maintain truck and trailer compliance files, including cab cards, insurance records, and motor carrier authority documents.",
        ],
      },
      {
        heading: "Safety & Fleet Operations",
        bullets: [
          "Review Hours of Service logs in ReguLog ELD and Rawen for missing miles, skipped pre-trip inspections (PTIs), and rule violations. Prepare daily log-check and driver vehicle inspection (DVIR) reports and follow up on findings.",
          "Maintain driver performance and bonus worksheets using safety and inspection records.",
          "Create truck maintenance work orders and process oil-change, repair, and expense invoices. Enter fuel invoices and mileage records in MicroMiles.",
          "Maintain the parts catalog in Zoho Inventory by researching and recording part descriptions and specifications.",
        ],
      },
      {
        heading: "Dispatch Support",
        bullets: [
          "Dispatched drivers and coordinated loads using LoadStop and Awako TMS. Used Vonage for driver communication.",
        ],
      },
    ],
  },
  {
    role: "Sales Executive",
    company: "Step More In Solution PVT (LTD)",
    time: "2026",
    text: "Promoted and sold company products through direct conversations with prospective clients.",
    current: false,
    details: [{
      bullets: [
        "Contacted prospects, explained product features and benefits, and matched company offerings to client needs.",
        "Answered product questions and followed up with interested clients through the sale.",
      ],
    }],
  },
  {
    role: "Sales Executive & Client Account Representative",
    company: "The Global Estimation",
    time: "Nov 2024 – Apr 2025",
    text: "Developed business with construction companies for estimating projects, website services, and organic search engine optimization (SEO).",
    current: false,
    details: [{
      bullets: [
        "Reached construction company owners through cold calls, emails, and voicemails to identify estimating opportunities and acquire clients.",
        "Secured estimating projects and handed project requirements to the estimating team for delivery.",
        "Advised prospects on website promotion and keyword-based organic SEO, then handed requirements to the web and SEO team.",
      ],
    }],
  },
  {
    role: "Sales Agent",
    company: "Ak Internationals",
    time: "2024",
    text: "Built foundational sales experience in outbound calling, product pitching, and customer communication.",
    current: false,
    details: [{
      bullets: [
        "Made outbound calls, introduced products, and responded to customer inquiries.",
        "Practiced lead qualification, objection handling, and follow-up with interested prospects.",
      ],
    }],
  },
  {
    role: "Computer & Laptop Hardware Repair and Sales Assistant",
    company: "Computer & Laptop Repair Shop — Hall Road, Lahore",
    time: "2023 · 4 months",
    text: "Supported wholesale sales and repair operations in a computer hardware shop on Hall Road.",
    current: false,
    details: [{
      bullets: [
        "Supported wholesale sales of branded computers and sold replacement laptop batteries to customers.",
        "Assisted with hardware checks, fault diagnosis, and desktop and laptop repairs in the shop.",
      ],
    }],
  },
];

/** Sanitized product case studies — no internal credentials, schemas, or prod IDs. */
export const PROJECTS = [
  {
    id: "compliance",
    name: "Driver Compliance Portal",
    eyebrow: "Product",
    summary:
      "A fleet compliance workspace for tracking driver documents, medical cards, drug tests, and future renewal plans — designed so HR can see what needs action today without digging through folders.",
    outcomes: [
      "Unified driver dossiers with expiry-aware alerts",
      "Today / future-plan views for renewal workload",
      "Operational history and readiness summaries for audits",
    ],
    stack: ["React", "TanStack Router", "Supabase", "Vite"],
  },
  {
    id: "admin",
    name: "Admin & Attendance Desk",
    eyebrow: "Product",
    summary:
      "An isolated HR desk for employee attendance, directory, expenses, and payroll-adjacent workflows — visually and architecturally separated from the driver compliance module.",
    outcomes: [
      "Attendance tracking with clear employee records",
      "Directory, expenses, and activity logging in one shell",
      "Module isolation so Compliance and Admin never share stores",
    ],
    stack: ["React", "Zustand", "Supabase Auth", "jsPDF"],
  },
] as const;

/** Transcribed from the original certificate image supplied by the CV owner.
 * Preserve the printed date as-is: 10/09/2023 (no month/day reinterpretation).
 * Original uploaded image is served unchanged from /public/cv.
 */
export const COURSE_RECORD = {
  title: "Certificate in Office Management",
  provider: "The Brains College of Information Technology and Hardware Engineering",
  campus: "Queens Road Campus, Lahore",
  duration: "Three (3) months",
  date: "10/09/2023",
  grade: "A",
  studentId: "E-0012",
  studyContext: "Completed during my first year of studies while working.",
  modules: [
    "Windows",
    "Internet",
    "Excel",
    "Power Point",
    "MS Word",
    "Switch Max",
    "Microsoft Access",
    "Inpage",
    "Hardware Tips",
  ],
  imageUrl: "/cv/brains-office-management-certificate.png",
  imageFilename: "Brains-College-Office-Management-Certificate.png",
} as const;

export const EDUCATION = [
  {
    title: "BS Information Technology (BSIT)",
    place: "Virtual University of Pakistan",
    note: "Enrolled · 2026",
    detail:
      "Undergraduate IT program covering systems, databases, networks, and applied computing — pursued alongside full-time HR and fleet compliance work at Shaheen Transport.",
  },
  {
    title: "Intermediate in Computer Science (ICS)",
    place: "Islamiya Higher Secondary College",
    note: "Grade C+",
    detail:
      "Higher-secondary computer science stream with programming fundamentals, mathematics, and core IT subjects that set up later product and automation work.",
  },
  {
    title: "Matriculation in Computer Science",
    place: "Al-Nasir High School",
    note: "Grade B+",
    detail:
      "Secondary education with a computer science focus — early grounding in computing, logic, and structured problem-solving.",
  },
] as const;

export type SkillItem = { label: string; icon: string; tone: "violet" | "teal" | "amber" | "rose" | "slate" | "indigo" };

export const SKILL_GROUPS: { id: string; label: string; items: SkillItem[] }[] = [
  {
    id: "hr",
    label: "HR, Compliance & Safety",
    items: [
      { label: "Attendance & Payroll", icon: "📅", tone: "teal" },
      { label: "Safety & DVIR Reporting", icon: "🛡️", tone: "violet" },
      { label: "HOS Logs", icon: "⏱️", tone: "amber" },
      { label: "ReguLog ELD", icon: "🚛", tone: "indigo" },
      { label: "Rawen", icon: "🗂️", tone: "slate" },
      { label: "CDL & Medical Records", icon: "🩺", tone: "rose" },
    ],
  },
  {
    id: "sales",
    label: "Sales & Communication",
    items: [
      { label: "Cold Calling", icon: "📞", tone: "rose" },
      { label: "Client Acquisition", icon: "🤝", tone: "violet" },
      { label: "Strategic Communication", icon: "💬", tone: "teal" },
      { label: "Direct Sales & Organic SEO", icon: "🎯", tone: "amber" },
      { label: "Lead Generation", icon: "📈", tone: "indigo" },
    ],
  },
  {
    id: "marketing",
    label: "Marketing & Computer Basics",
    items: [
      { label: "SEO Basics", icon: "🔎", tone: "indigo" },
      { label: "Facebook Page Marketing", icon: "📣", tone: "teal" },
      { label: "Instagram Page Marketing", icon: "📲", tone: "rose" },
      { label: "Excel & Spreadsheets", icon: "📊", tone: "amber" },
      { label: "Windows Installation", icon: "🖥️", tone: "slate" },
      { label: "PC/Laptop Hardware Basics", icon: "🔧", tone: "violet" },
    ],
  },
  {
    id: "tech",
    label: "Tech & Digital",
    items: [
      { label: "Lovable", icon: "💜", tone: "violet" },
      { label: "Vercel", icon: "▲", tone: "slate" },
      { label: "GitHub", icon: "⌘", tone: "indigo" },
      { label: "Termux", icon: "💻", tone: "teal" },
      { label: "Gemini CLI", icon: "✨", tone: "amber" },
      { label: "CapCut", icon: "🎬", tone: "rose" },
      { label: "VN Editor", icon: "🎞️", tone: "violet" },
      { label: "Keyframe Animation", icon: "🪄", tone: "teal" },
    ],
  },
];

export const LANGUAGES = [
  { name: "English", level: "Professional" },
  { name: "Urdu", level: "Native" },
  { name: "Punjabi", level: "Native" },
] as const;

export const INTERESTS = [
  {
    title: "Video editing & content",
    text: "High-energy anime edits with beat syncing, velocity, and keyframe animation in CapCut and VN Editor — sharpening timing, hierarchy, and shipping polished cuts on deadline.",
  },
  {
    title: "Tech exploration",
    text: "Building web apps and AI-assisted tools with Lovable, Vercel, GitHub, Termux, and Gemini CLI — the same craft behind the compliance and attendance products above.",
  },
] as const;

/**
 * Held back from public web + PDF until owner approval (`METRICS_PUBLIC`).
 * `unverified: true` = from prior CV page, not independently validated.
 */
export const METRICS = [
  {
    value: "60+",
    caption: "Drivers managed for DOT/DMV compliance",
    unverified: true,
  },
  {
    value: "100%",
    caption: "Compliance rate maintained",
    unverified: true,
  },
  {
    value: "500+",
    caption: "Daily outbound calls executed",
    unverified: true,
  },
  {
    value: "15+",
    caption: "Enterprise projects secured in one month",
    unverified: true,
  },
  {
    value: "20+",
    caption: "Employees managed weekly for HR/Payroll",
    unverified: true,
  },
] as const;

export const FAQ = [
  {
    q: "What do you focus on day to day?",
    a: "I manage employee attendance, payroll reporting, and recruitment alongside driver and fleet compliance, safety reporting, and fleet expense records.",
  },
  {
    q: "Do you build the software you use?",
    a: "Yes — I designed and ship the Driver Compliance and Admin & Attendance web apps used internally, from UX through deployment.",
  },
  {
    q: "How can I reach you?",
    a: "Email yousafranaitx@gmail.com or call 03196658197. Based in Lahore, Pakistan.",
  },
] as const;

export const NAV = [
  { id: "home", label: "Home" },
  { id: "experience", label: "Experience" },
  { id: "projects", label: "Projects" },
  { id: "skills", label: "Skills" },
  { id: "education", label: "Education" },
  { id: "contact", label: "Contact" },
] as const;
