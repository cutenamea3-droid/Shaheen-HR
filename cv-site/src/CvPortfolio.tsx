import { useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft, Award, BriefcaseBusiness, Download, Eye, Globe2, GraduationCap,
  Layers, Mail, MapPin, Phone, SquareCheck, UserRound, Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  COURSE_RECORD, EDUCATION, EXPERIENCE, FAQ, INTERESTS, LANGUAGES,
  NAV, PROFILE, PROJECTS, SKILL_GROUPS,
} from "./content";
import { CvA4Resume } from "./CvA4Resume";
import signatureImage from "./yousaf-signature.png";
import "./cv-portfolio.css";

function Section({ id, title, icon: Icon, children }: {
  id?: string;
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section id={id} className="cv-card">
      <h2><Icon aria-hidden />{title}</h2>
      <div className="cv-card-body">{children}</div>
    </section>
  );
}

function SkillList({ groups }: { groups: typeof SKILL_GROUPS }) {
  return groups.map((group) => (
    <div className="cv-entry" key={group.id}>
      <h3>{group.label}</h3>
      <ul className="cv-checks">
        {group.items.map((item) => <li key={item.label}>{item.label}</li>)}
      </ul>
    </div>
  ));
}

function Job({ job }: { job: (typeof EXPERIENCE)[number] }) {
  return (
    <article className="cv-entry">
      <div className="cv-job-heading">
        <div><h3>{job.role}</h3><p>{job.company}</p></div>
        <span className={job.current ? "cv-date cv-date-current" : "cv-date"}>{job.time}</span>
      </div>
      {job.current ? (
        <ul className="cv-checks">{job.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>
      ) : <p>{job.text}</p>}
    </article>
  );
}

function ContactLinks() {
  return (
    <ul className="cv-contact-links">
      <li><a href={PROFILE.phoneHref}><Phone aria-hidden />{PROFILE.phone}</a></li>
      <li><a href={PROFILE.emailHref}><Mail aria-hidden />{PROFILE.email}</a></li>
      <li><MapPin aria-hidden />{PROFILE.location}</li>
    </ul>
  );
}

export function CvPortfolio({ dashboardHref }: { dashboardHref?: string } = {}) {
  const [mailOpened, setMailOpened] = useState(false);
  const [currentRole, ...earlierRoles] = EXPERIENCE;
  const certificateDetails = [
    ["Duration", COURSE_RECORD.duration], ["Grade", COURSE_RECORD.grade],
    ["Issue date", COURSE_RECORD.date], ["Reference no.", COURSE_RECORD.reference],
    ["Roll number", COURSE_RECORD.rollNumber],
  ];

  function onContactSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const message = String(data.get("message") ?? "").trim();
    const subject = encodeURIComponent(`Portfolio inquiry from ${name || "visitor"}`);
    const body = encodeURIComponent(`${message}\n\n— ${name}\n${email}`);
    window.location.href = `${PROFILE.emailHref}?subject=${subject}&body=${body}`;
    setMailOpened(true);
  }

  return (
    <div className="cv-theme">
      <nav className="cv-nav" aria-label="CV sections">
        <div className="cv-nav-inner">
          {dashboardHref ? (
            <a href={dashboardHref} className="cv-dashboard" aria-label="Back to Dashboard">
              <ArrowLeft aria-hidden /> Dashboard
            </a>
          ) : <a className="cv-dashboard" href="#home">{PROFILE.shortName}</a>}
          <div className="cv-nav-links">
            {NAV.map((item) => <a key={item.id} href={`#${item.id}`}>{item.label}</a>)}
          </div>
          <CvA4Resume />
        </div>
      </nav>

      <main className="cv-wrap">
        <div className="cv-spread">
          <div className="cv-sheet cv-sheet-profile">
            <header className="cv-hero" id="home">
              <img className="cv-portrait" src={PROFILE.portraitUrl} alt={PROFILE.fullName} width="136" height="136" />
              <div>
                <h1>{PROFILE.fullName}</h1>
                <p className="cv-role">{PROFILE.role}</p>
                <ContactLinks />
              </div>
            </header>

            <div className="cv-sheet-content cv-columns cv-profile-columns">
              <div className="cv-column">
                <Section title="Professional Summary" icon={UserRound}>
                  <p>{PROFILE.summary}</p>
                </Section>
                <Section id="skills" title="Core Skills" icon={SquareCheck}>
                  <SkillList groups={SKILL_GROUPS.slice(0, 2)} />
                </Section>
                <Section id="education" title="Education" icon={GraduationCap}>
                  {EDUCATION.map((item) => (
                    <article className="cv-entry" key={item.title}>
                      <h3>{item.title}</h3>
                      <p>{item.place}</p>
                      <p className="cv-muted">{item.note}</p>
                      <p>{item.detail}</p>
                    </article>
                  ))}
                </Section>
              </div>

              <div className="cv-column">
                <Section title="Course Certificate" icon={Award}>
                  <h3>{COURSE_RECORD.title}</h3>
                  <p>{COURSE_RECORD.provider}</p>
                  <p className="cv-muted">{COURSE_RECORD.campus}</p>
                  <dl className="cv-facts">
                    {certificateDetails.map(([label, value]) => (
                      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                    ))}
                  </dl>
                  <h3 className="cv-subheading">Course Components</h3>
                  <ul className="cv-checks">
                    {COURSE_RECORD.modules.map((module) => <li key={module}>{module}</li>)}
                  </ul>
                  <div className="cv-certificate-actions">
                    <a href={COURSE_RECORD.imageUrl} target="_blank" rel="noopener noreferrer">
                      <Eye aria-hidden /> View Certificate
                    </a>
                    <a href={COURSE_RECORD.imageUrl} download={COURSE_RECORD.imageFilename}>
                      <Download aria-hidden /> Download Certificate
                    </a>
                  </div>
                </Section>
                <Section title="Languages" icon={Globe2}>
                  <dl className="cv-facts cv-languages">
                    {LANGUAGES.map((lang) => (
                      <div key={lang.name}><dt>{lang.name}</dt><dd>{lang.level}</dd></div>
                    ))}
                  </dl>
                </Section>
                <Section title="Interests" icon={UserRound}>
                  {INTERESTS.map((item) => (
                    <div className="cv-entry" key={item.title}><h3>{item.title}</h3><p>{item.text}</p></div>
                  ))}
                </Section>
              </div>
            </div>
            <div className="cv-sheet-edge" aria-hidden />
          </div>

          <div className="cv-sheet cv-sheet-career">
            <div className="cv-sheet-content cv-column">
              <Section id="experience" title="Work Experience" icon={BriefcaseBusiness}>
                <Job job={currentRole} />
                {earlierRoles.slice(0, 2).map((job) => <Job key={job.company} job={job} />)}
              </Section>
              <div className="cv-columns">
                <div className="cv-column">
                  <Section title="Earlier Experience" icon={Wrench}>
                    {earlierRoles.slice(2).map((job) => <Job key={job.company} job={job} />)}
                  </Section>
                </div>
                <div className="cv-column">
                  <Section id="projects" title="Selected Projects" icon={Layers}>
                    {PROJECTS.map((project) => (
                      <article className="cv-entry" key={project.id}>
                        <h3>{project.name}</h3>
                        <p>{project.summary}</p>
                        <ul className="cv-checks">
                          {project.outcomes.map((outcome) => <li key={outcome}>{outcome}</li>)}
                        </ul>
                        <p className="cv-muted">{project.stack.join(" · ")}</p>
                      </article>
                    ))}
                  </Section>
                  <Section title="Additional Skills" icon={SquareCheck}>
                    <SkillList groups={SKILL_GROUPS.slice(2)} />
                  </Section>
                </div>
              </div>
              <div className="cv-signature">
                <img src={signatureImage} alt="Yousaf’s signature" width="145" />
                <strong>{PROFILE.fullName}</strong>
              </div>
            </div>
            <div className="cv-sheet-edge" aria-hidden />
          </div>
        </div>

        <div className="cv-extras cv-columns">
          <Section id="contact" title="Contact" icon={Mail}>
            <ContactLinks />
            <form className="cv-form" onSubmit={onContactSubmit}>
              <label>Name<input name="name" autoComplete="name" required /></label>
              <label>Email<input name="email" type="email" autoComplete="email" required /></label>
              <label>Message<textarea name="message" required /></label>
              <button className="cv-btn cv-btn-primary" type="submit">Open email draft</button>
              {mailOpened && <p role="status">If your email app didn’t open, email me directly using the address above.</p>}
            </form>
            <CvA4Resume />
          </Section>
          <Section title="FAQ" icon={UserRound}>
            {FAQ.map(({ q, a }) => <details className="cv-faq" key={q}><summary>{q}</summary><p>{a}</p></details>)}
          </Section>
        </div>
      </main>
    </div>
  );
}
