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
import { useDemo } from "../src/components/demo-provider";
import { tripStatusFor } from "../src/components/trip-status";

export default function Home() {
  const { locale, setLocale, state } = useDemo();
  const kn = locale === "kn";
  const copy = uiCopy[locale].landing;
  const trip = tripStatusFor(state);
  const truck = state.vehicles[0];
  const stops = state.route.routes[0]?.stops ?? [];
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
          <a href="#collection">{kn ? "ಸಂಗ್ರಹ ಮಾರ್ಗ" : "Collection map"}</a>
          <Link href="/data-assumptions">{copy.dataLink}</Link>
        </nav>
        <div className="header-actions">
          <button className="quiet-button" onClick={() => setLocale(kn ? "en" : "kn")}>
            <Languages size={18} />
            {kn ? "English" : "ಕನ್ನಡ"}
          </button>
          <Link className="secondary-button" href="/login">
            <UserRound size={17} />
            {uiCopy[locale].signIn}
          </Link>
        </div>
      </header>
      <section className="hero" id="main-content">
        <div className="wrap">
          <div className="hero-copy">
            <div className="pilot">
              <MapPin size={16} />
              {kn ? "ಮಹದೇವಪುರ · ಬೆಂಗಳೂರು" : "Mahadevapura, Bengaluru"}
              <span>{kn ? "ಡೆಮೊ" : "Pilot demo"}</span>
            </div>
            <h1>
              {kn ? "ಸ್ವಚ್ಛ ರಸ್ತೆಗಳು." : "Cleaner streets."}
              <br />
              <em>{kn ? "ನಮ್ಮ ಬೆಂಗಳೂರು." : "Namma Bengaluru."}</em>
            </h1>
            <p>
              {kn
                ? copy.sub
                : "Request a pickup, report waste on your street, and follow the collection truck through your neighbourhood."}
            </p>
            <div className="hero-actions">
              <Link data-testid="hero-citizen" className="primary-button" href="/citizen">
                {copy.primaryAction}
                <ArrowRight />
              </Link>
              <a className="secondary-button" href="#collection">
                <Truck />
                {kn ? "ವಾಹನ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ" : "Track truck"}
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
            <h2>{kn ? "ಸಂಗ್ರಹ ಮಾರ್ಗ" : "Collection map"}</h2>
          </div>
          <Link className="secondary-button" href="/collector">
            <Route size={17} />
            {copy.roles.collector.action}
          </Link>
        </div>
        <BengaluruMap
          markers={[
            { id: truck.id, label: truck.label, location: truck.location, kind: "vehicle" },
            ...stops.map((s) => ({
              id: s.id,
              label: s.sequence + ". " + s.locality,
              location: s.location,
              kind: s.kind,
            })),
          ]}
          vehiclePaths={state.route.roadPathByVehicle}
          tripStatus={trip}
          geometrySource={state.route.roadGeometrySource}
          height="clamp(360px,48vh,560px)"
        />
      </section>
      <footer className="wrap">
        <span>Bengaluru Smart Waste · {copy.badge}</span>
        <Link href="/data-assumptions">{copy.dataLink}</Link>
      </footer>
    </main>
  );
}
