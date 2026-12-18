/**
 * Premium interactive WEB portfolio (Framer-quality craft).
 * Separate from A4 résumé — see CvA4Resume.
 * No empty initials panel. Metrics gated by METRICS_PUBLIC.
 */
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Building2,
  Calendar,
  ChevronDown,
  BookOpen,
  Download,
  Eye,
  GraduationCap,
  Mail,
  MapPin,
  Minus,
  Phone,
  Plus,
} from "lucide-react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import {
  COURSE_RECORD,
  EDUCATION,
  EXPERIENCE,
  FAQ,
  INTERESTS,
  LANGUAGES,
  METRICS_PUBLIC,
  NAV,
  PROFILE,
  PROJECTS,
  SKILL_GROUPS,
} from "./content";
import { CvA4Resume } from "./CvA4Resume";
import "./cv-portfolio.css";

const NAV_OFFSET = 112;

type CvPortfolioProps = {
  /** Quiet exit back to the management portal. Omit on standalone cv-site. */
  dashboardHref?: string;
};

type RiseDir = "up" | "down" | "left" | "right";

function useScrollReveal<T extends HTMLElement>(delayMs = 0) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.classList.add("is-in");
      return;
    }
    let timer: number | undefined;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          timer = window.setTimeout(() => {
            el.classList.add("is-in");
          }, delayMs);
          io.unobserve(el);
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -5% 0px" },
    );
    io.observe(el);
    return () => {
      if (timer) window.clearTimeout(timer);
      io.disconnect();
    };
  }, [delayMs]);
  return ref;
}

function Rise({
  children,
  className = "",
  id,
  dir = "up",
  delayMs = 0,
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
  dir?: RiseDir;
  delayMs?: number;
}) {
  const ref = useScrollReveal<HTMLDivElement>(delayMs);
  return (
    <div
      id={id}
      ref={ref}
      className={`cv-rise cv-rise-${dir} ${className}`.trim()}
      style={delayMs ? ({ "--cv-rise-delay": `${delayMs}ms` } as React.CSSProperties) : undefined}
    >
      {children}
    </div>
  );
}

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const reduce = useReducedMotion();

  return (
    <div className={`cv-faq-item cv-glass-soft${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="cv-faq-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="cv-faq-q">{q}</span>
        <span className="cv-faq-icon" aria-hidden>
          {open ? <Minus className="cv-ico" strokeWidth={2.25} /> : <Plus className="cv-ico" strokeWidth={2.25} />}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            id={panelId}
            key="panel"
            className="cv-faq-panel"
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: reduce ? 1 : 0 }}
            transition={{ duration: reduce ? 0 : 0.28, ease: [0.22, 0.7, 0.2, 1] }}
          >
            <p>{a}</p>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export function CvPortfolio({ dashboardHref }: CvPortfolioProps = {}) {
  const [skillId, setSkillId] = useState(SKILL_GROUPS[0]?.id ?? "hr");
  const [activeNav, setActiveNav] = useState("home");
  const [formSent, setFormSent] = useState(false);
  const reduce = useReducedMotion();
  const skillGroup = SKILL_GROUPS.find((g) => g.id === skillId) ?? SKILL_GROUPS[0];

  const onScrollSpy = useEffectEvent(() => {
    const ids = NAV.map((n) => n.id);
    const nearBottom =
      window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 72;
    if (nearBottom) {
      setActiveNav(ids[ids.length - 1] ?? "contact");
      return;
    }
    let current = ids[0] ?? "home";
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (el.getBoundingClientRect().top <= NAV_OFFSET) current = id;
    }
    setActiveNav(current);
  });

  useEffect(() => {
    onScrollSpy();
    window.addEventListener("scroll", onScrollSpy, { passive: true });
    window.addEventListener("hashchange", onScrollSpy);
    return () => {
      window.removeEventListener("scroll", onScrollSpy);
      window.removeEventListener("hashchange", onScrollSpy);
    };
  }, [onScrollSpy]);

  function onNavClick(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    const y = el.getBoundingClientRect().top + window.scrollY - (NAV_OFFSET - 24);
    window.history.pushState(null, "", `#${id}`);
    window.scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
    setActiveNav(id);
  }

  function onContactSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const message = String(data.get("message") ?? "").trim();
    const subject = encodeURIComponent(`Portfolio inquiry from ${name || "visitor"}`);
    const body = encodeURIComponent(`${message}\n\n— ${name}\n${email}`);
    window.location.href = `${PROFILE.emailHref}?subject=${subject}&body=${body}`;
    setFormSent(true);
  }

  void METRICS_PUBLIC;

  const ease = [0.22, 0.7, 0.2, 1] as const;
  const heroMotion = reduce
    ? undefined
    : {
        initial: { opacity: 0, y: 28 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.62, ease },
      };

  return (
    <div className="cv-theme">
      <div className="cv-atmosphere" aria-hidden>
        <span className="cv-orb cv-orb-a" />
        <span className="cv-orb cv-orb-b" />
        <span className="cv-orb cv-orb-c" />
      </div>

      <div className="cv-nav-chrome cv-no-print">
        <div className="cv-shell">
          <nav aria-label="Portfolio sections" className="cv-nav cv-glass">
            {dashboardHref ? (
              <a
                href={dashboardHref}
                className="cv-back-dash"
                title="Back to Dashboard"
                aria-label="Back to Dashboard"
              >
                <ArrowLeft className="cv-ico" aria-hidden strokeWidth={2.25} />
                <span>Dashboard</span>
              </a>
            ) : null}
            <a
              href="#home"
              className="cv-nav-brand"
              onClick={(e) => onNavClick(e, "home")}
            >
              {PROFILE.brand} <span className="accent">{PROFILE.brandAccent}</span>
            </a>
            <LayoutGroup id="cv-nav-tabs">
              <div className="cv-nav-links">
                {NAV.map((item) => {
                  const active = activeNav === item.id;
                  return (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      aria-current={active ? "true" : undefined}
                      onClick={(e) => onNavClick(e, item.id)}
                    >
                      {active ? (
                        <motion.span
                          layoutId="cv-nav-pill"
                          className="cv-nav-pill"
                          transition={
                            reduce
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 420, damping: 36, mass: 0.7 }
                          }
                        />
                      ) : null}
                      <span className="cv-nav-label">{item.label}</span>
                    </a>
                  );
                })}
              </div>
            </LayoutGroup>
            <CvA4Resume label="Download Resume" />
          </nav>
        </div>
      </div>

      <div className="cv-shell">
        <header id="home" className="cv-hero">
          <Rise dir="left">
            <motion.div {...(heroMotion ?? {})}>
              <p className="cv-kicker">Personal portfolio</p>
              <h1>
                Muhammad <span className="accent">Yousaf</span>
                <br />
                <span className="italic">Shahzad</span>
              </h1>
              <p className="cv-role-line">
                {PROFILE.role} <span>· {PROFILE.company}</span>
              </p>
              <div className="cv-pills" aria-label="Focus areas">
                {PROFILE.tags.map((tag) => (
                  <span key={tag} className="cv-pill cv-glass-chip">
                    {tag}
                  </span>
                ))}
              </div>
              <p className="cv-bio">{PROFILE.summary}</p>
              <div className="cv-meta">
                <span className="cv-meta-row cv-glass-chip">
                  <MapPin className="cv-ico" aria-hidden />
                  {PROFILE.location}
                </span>
                <a href={PROFILE.phoneHref} className="cv-meta-row cv-glass-chip">
                  <Phone className="cv-ico" aria-hidden />
                  {PROFILE.phone}
                </a>
                <a href={PROFILE.emailHref} className="cv-meta-row cv-glass-chip">
                  <Mail className="cv-ico" aria-hidden />
                  {PROFILE.email}
                </a>
              </div>
              <div className="cv-hero-actions cv-no-print">
                <a
                  href="#projects"
                  className="cv-btn cv-btn-ghost cv-glass-chip"
                  onClick={(e) =>
                    onNavClick(e as unknown as React.MouseEvent<HTMLAnchorElement>, "projects")
                  }
                >
                  View projects
                </a>
                <a
                  href="#contact"
                  className="cv-btn cv-btn-primary"
                  onClick={(e) =>
                    onNavClick(e as unknown as React.MouseEvent<HTMLAnchorElement>, "contact")
                  }
                >
                  Contact
                </a>
              </div>
            </motion.div>
          </Rise>

          <Rise className="cv-portrait-wrap" dir="right" delayMs={90}>
            <figure className="cv-portrait cv-glass-frame">
              <picture>
                <source srcSet="/cv/portrait.webp" type="image/webp" />
                <img
                  src="/cv/portrait.jpg"
                  alt="Portrait of Muhammad Yousaf Shahzad"
                  width={800}
                  height={1000}
                  decoding="async"
                  fetchPriority="high"
                />
              </picture>
            </figure>
          </Rise>
        </header>

        <Rise id="experience" className="cv-section" dir="up">
          <section aria-labelledby="experience-heading">
            <div className="cv-section-head">
              <h2 id="experience-heading">Experience</h2>
              <p>HR, fleet compliance, safety, dispatch, and sales.</p>
            </div>
            <div className="cv-exp-list">
              {EXPERIENCE.map((job, i) => (
                <Rise key={`${job.company}-${job.time}`} dir={i % 2 === 0 ? "left" : "right"} delayMs={40 * i}>
                  <article className="cv-exp-row cv-glass-card">
                    <p className="cv-exp-when">
                      <Calendar className="cv-ico" aria-hidden />
                      {job.time}
                    </p>
                    <div className="cv-exp-main">
                      <h3>{job.role}</h3>
                      <p className="co">
                        <Building2 className="cv-ico" aria-hidden />
                        {job.company}
                      </p>
                      <p className="body">{job.text}</p>
                      <details className="cv-exp-details">
                        <summary>
                          <ChevronDown className="cv-ico" aria-hidden />
                          <span>View responsibilities</span>
                        </summary>
                        {job.details.map(({ heading, bullets }) => (
                          <div className="cv-exp-detail-group" key={heading ?? job.role}>
                            {heading && <h4>{heading}</h4>}
                            <ul>{bullets.map((item) => <li key={item}>{item}</li>)}</ul>
                          </div>
                        ))}
                      </details>
                    </div>
                    <p className="cv-exp-status" data-current={job.current}>
                      {job.current ? "Current" : "Past"}
                    </p>
                  </article>
                </Rise>
              ))}
            </div>
          </section>
        </Rise>

        <Rise id="projects" className="cv-section" dir="up">
          <section aria-labelledby="projects-heading">
            <div className="cv-section-head">
              <h2 id="projects-heading">Selected work</h2>
              <p>Sanitized product case studies — no credentials, schemas, or prod IDs.</p>
            </div>
            {PROJECTS.map((project, index) => (
              <Rise key={project.id} dir={index % 2 === 0 ? "up" : "down"} delayMs={50 * index}>
                <article className="cv-case cv-glass-card">
                  <div className="cv-case-index" aria-hidden>
                    {String(index + 1).padStart(2, "0")}
                  </div>
                  <div>
                    <p className="cv-case-eyebrow">{project.eyebrow}</p>
                    <h3>{project.name}</h3>
                    <p className="cv-case-lead">{project.summary}</p>
                    <ul className="cv-case-points">
                      {project.outcomes.map((o) => (
                        <li key={o}>{o}</li>
                      ))}
                    </ul>
                    <div className="cv-case-stack">
                      {project.stack.map((s) => (
                        <span key={s} className="cv-glass-chip">
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                </article>
              </Rise>
            ))}
          </section>
        </Rise>

        <Rise id="skills" className="cv-section" dir="left">
          <section aria-labelledby="skills-heading">
            <div className="cv-section-head">
              <h2 id="skills-heading">Skills</h2>
              <p>Stylish skill tiles — tools and methods used weekly.</p>
            </div>
            <div className="cv-skills cv-glass-panel">
              <div className="cv-skill-tabs" role="tablist" aria-label="Skill categories">
                {SKILL_GROUPS.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    role="tab"
                    className="cv-skill-tab"
                    aria-selected={skillId === group.id}
                    onClick={() => setSkillId(group.id)}
                  >
                    {group.label}
                  </button>
                ))}
              </div>
              <div
                className="cv-skill-panel"
                role="tabpanel"
                aria-label={skillGroup?.label ?? "Skills"}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={skillGroup?.id ?? "skills"}
                    initial={reduce ? false : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduce ? { opacity: 1, y: 0 } : { opacity: 0, y: -10 }}
                    transition={{ duration: reduce ? 0 : 0.28, ease }}
                  >
                    <h3>{skillGroup?.label}</h3>
                    <div className="cv-skill-tiles">
                      {(skillGroup?.items ?? []).map((item) => (
                        <div key={item.label} className="cv-skill-tile" data-tone={item.tone}>
                          <span className="ico" aria-hidden>
                            {item.icon}
                          </span>
                          <span className="lbl">{item.label}</span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </section>
        </Rise>

        <Rise id="education" className="cv-section" dir="up">
          <section aria-labelledby="education-heading">
            <div className="cv-section-head">
              <h2 id="education-heading">Education &amp; languages</h2>
            </div>
            <div className="cv-edu-grid">
              <Rise dir="left" delayMs={40}>
                <div className="cv-edu-col cv-glass-panel">
                  <p className="cv-edu-col-label">Education</p>
                  {EDUCATION.map((ed) => (
                    <div key={ed.title} className="cv-edu-item">
                      <h3>
                        <GraduationCap className="cv-ico cv-ico-inline" aria-hidden />
                        {ed.title}
                      </h3>
                      <p className="cv-edu-meta">
                        {ed.place} · <span className="note">{ed.note}</span>
                      </p>
                      <p className="cv-edu-detail">{ed.detail}</p>
                    </div>
                  ))}
                  <div className="cv-edu-item cv-course-record">
                    <h3>
                      <BookOpen className="cv-ico cv-ico-inline" aria-hidden />
                      {COURSE_RECORD.title}
                    </h3>
                    <p className="cv-edu-meta">
                      {COURSE_RECORD.provider} · <span className="note">{COURSE_RECORD.duration} · Grade {COURSE_RECORD.grade}</span>
                    </p>
                    <p className="cv-edu-detail">
                      Issued {COURSE_RECORD.date} · Student ID {COURSE_RECORD.studentId} · {COURSE_RECORD.campus}.
                    </p>
                    <p className="cv-edu-detail">{COURSE_RECORD.studyContext}</p>
                    <p className="cv-edu-detail">
                      Course components: {COURSE_RECORD.modules.join(", ")}.
                    </p>
                    <a
                      className="cv-certificate-preview"
                      href={COURSE_RECORD.imageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="View original Brains College certificate"
                    >
                      <img src={COURSE_RECORD.imageUrl} alt="Original Brains College Certificate in Office Management" loading="lazy" />
                    </a>
                    <div className="cv-course-actions cv-no-print">
                      <a href={COURSE_RECORD.imageUrl} target="_blank" rel="noopener noreferrer" aria-label="View original certificate">
                        <Eye className="cv-ico" aria-hidden /> View Certificate
                      </a>
                      <a href={COURSE_RECORD.imageUrl} download={COURSE_RECORD.imageFilename} aria-label="Download original certificate image">
                        <Download className="cv-ico" aria-hidden /> Download Certificate
                      </a>
                    </div>
                  </div>
                </div>
              </Rise>
              <Rise dir="right" delayMs={90}>
                <div className="cv-edu-col cv-glass-panel">
                  <p className="cv-edu-col-label">Languages</p>
                  <ul className="cv-lang-list">
                    {LANGUAGES.map((lang) => (
                      <li key={lang.name}>
                        <strong>{lang.name}</strong>
                        <span>{lang.level}</span>
                      </li>
                    ))}
                  </ul>
                  {INTERESTS.map((interest) => (
                    <div key={interest.title} className="cv-interest">
                      <h3>{interest.title}</h3>
                      <p>{interest.text}</p>
                    </div>
                  ))}
                </div>
              </Rise>
            </div>
          </section>
        </Rise>

        <Rise className="cv-section" dir="down">
          <section aria-labelledby="faq-heading">
            <div className="cv-section-head">
              <h2 id="faq-heading">FAQ</h2>
              <p>Short answers for recruiters and collaborators.</p>
            </div>
            <div className="cv-faq">
              {FAQ.map((item, i) => (
                <Rise key={item.q} dir="up" delayMs={35 * i}>
                  <FaqItem q={item.q} a={item.a} />
                </Rise>
              ))}
            </div>
          </section>
        </Rise>

        <Rise id="contact" className="cv-section" dir="up">
          <section aria-labelledby="contact-heading" className="cv-contact">
            <Rise dir="left">
              <div>
                <p className="cv-kicker">Contact</p>
                <h3 id="contact-heading">
                  Let’s talk compliance, systems, or sales.
                </h3>
                <p className="lead">
                  Prefer email or phone? Use the details below. For applications, download the
                  resume — a separate A4 PDF, not a screenshot of this page.
                </p>
                <div className="cv-meta">
                  <a href={PROFILE.emailHref} className="cv-meta-row cv-glass-chip">
                    <Mail className="cv-ico" aria-hidden />
                    {PROFILE.email}
                  </a>
                  <a href={PROFILE.phoneHref} className="cv-meta-row cv-glass-chip">
                    <Phone className="cv-ico" aria-hidden />
                    {PROFILE.phone}
                  </a>
                </div>
                <div className="cv-contact-dl cv-no-print">
                  <CvA4Resume label="Download Resume" />
                </div>
              </div>
            </Rise>
            <Rise dir="right" delayMs={80}>
              <form className="cv-form cv-glass-panel" onSubmit={onContactSubmit}>
                <label>
                  Name
                  <input name="name" type="text" autoComplete="name" required />
                </label>
                <label>
                  Email
                  <input name="email" type="email" autoComplete="email" required />
                </label>
                <label>
                  Message
                  <textarea name="message" required />
                </label>
                <button type="submit" className="cv-btn cv-btn-primary w-fit">
                  Send message
                </button>
                <p className="cv-form-note">
                  {formSent
                    ? "Mail client opened — if nothing appeared, email me directly."
                    : "Opens mailto: — no server storage."}
                </p>
              </form>
            </Rise>
          </section>
        </Rise>

        <footer className="cv-footer">
          <p>
            © {new Date().getFullYear()} {PROFILE.shortName}. Interactive portfolio — resume download
            is available under Contact.
          </p>
        </footer>
      </div>
    </div>
  );
}
