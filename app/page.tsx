"use client";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Languages,
  MapPin,
  Route,
  Truck,
  UserRound,
  UsersRound,
  Recycle,
} from "lucide-react";
import { BengaluruMap } from "../src/components/bengaluru-map";
import { uiCopy } from "../src/data/copy";
import { useOperations } from "../src/components/operations-provider";
import { useAuth } from "../src/components/auth";

export default function Home() {
  const { locale, setLocale } = useOperations();
  const kn = locale === "kn";
  const copy = uiCopy[locale].landing;
  const user = useAuth();
  return (
    <main lang={locale}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header wrap">
        <Link className="app-brand" href="/">
          <span className="brand-mark">
            <Recycle />
          </span>
          <strong>
            Bengaluru <span>Smart Waste</span>
          </strong>
        </Link>
        <nav>
          <a href="#services">{kn ? "ಸೇವೆಗಳು" : "Services"}</a>
          <a href="#collection">{kn ? "ಸೇವಾ ಪ್ರದೇಶ" : "Service area"}</a>
          <Link href="/data-assumptions">{copy.dataLink}</Link>
        </nav>
        <div className="header-actions">
          <button className="quiet-button" onClick={() => setLocale(kn ? "en" : "kn")}>
            <Languages size={18} />
            {kn ? "English" : "ಕನ್ನಡ"}
          </button>
          <Link className="secondary-button" href={user ? "/" + user.role : "/login"}>
            <UserRound size={17} />
            {user ? uiCopy[locale].header[user.role] : uiCopy[locale].signIn}
          </Link>
        </div>
      </header>
      <section className="hero" id="main-content">
        <div className="wrap">
          <div className="hero-copy">
            <div className="pilot">
              <MapPin size={16} />
              {kn ? "ಮಹದೇವಪುರ · ಬೆಂಗಳೂರು" : "Mahadevapura, Bengaluru"}
            </div>
            <h1>
              {kn ? "ಸ್ವಚ್ಛ ರಸ್ತೆಗಳು." : "Cleaner streets."}
              <br />
              <em>{kn ? "ನಮ್ಮ ಬೆಂಗಳೂರು." : "Namma Bengaluru."}</em>
            </h1>
            <p>
              {kn
                ? copy.sub
                : "Request a pickup, report waste on your street, and track each request through cleanup."}
            </p>
            <div className="hero-actions">
              <Link data-testid="hero-citizen" className="primary-button" href="/citizen">
                {copy.primaryAction}
                <ArrowRight />
              </Link>
              <a className="secondary-button" href="#collection">
                <Truck />
                {kn ? "ಸೇವಾ ಪ್ರದೇಶ" : "Service area"}
              </a>
            </div>
          </div>
        </div>
      </section>
      <section id="services" className="wrap services">
        <h2>{kn ? copy.chooseTitle : "Choose your workspace"}</h2>
        <div className="roles">
          {(
            [
              ["citizen", UsersRound],
              ["collector", Truck],
              ["bbmp", Building2],
            ] as const
          ).map(([key, Icon]) => {
            const role = copy.roles[key];
            return (
              <Link
                className={"role " + key}
                data-testid={key === "bbmp" ? "hero-operations" : undefined}
                key={key}
                href={"/" + key}
              >
                <span>
                  <Icon />
                </span>
                <div>
                  <h3>{!kn && key === "bbmp" ? "BBMP operations" : role.title}</h3>
                  <p>{role.copy}</p>
                </div>
                <ArrowUpRight size={20} />
              </Link>
            );
          })}
        </div>
      </section>
      <section className="wrap collection" id="collection">
        <div className="split-heading">
          <div>
            <p className="eyebrow">
              <i className="status-light" />
              {copy.badge}
            </p>
            <h2>{kn ? "ಸೇವಾ ಪ್ರದೇಶ" : "Service area"}</h2>
          </div>
          <Link className="secondary-button" href="/data-assumptions">
            <Route size={17} />
            {kn ? "ಸೇವಾ ಮಾಹಿತಿ" : "How collection works"}
          </Link>
        </div>
        <BengaluruMap markers={[]} height="clamp(360px,48vh,560px)" />
      </section>
    </main>
  );
}
