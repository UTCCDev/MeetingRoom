"use client";

import { useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";

const RESEND_SECONDS = 60; // same as lib/login-code.ts

/** Sign-in for partner organisations: email → 6-digit code sent to it. */
export default function ExternalLogin({ callbackUrl }: { callbackUrl: () => string }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  useEffect(() => {
    if (sent) codeRef.current?.focus();
  }, [sent]);

  const requestCode = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/external-login/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      setCode("");
      setSent(true);
      setWait(RESEND_SECONDS);
    } catch (err) {
      setError((err instanceof Error && err.message) || "ขอรหัสไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async () => {
    if (!/^\d{6}$/.test(code)) {
      setError("กรุณากรอกรหัส 6 หลัก");
      return;
    }
    setError("");
    setBusy(true);
    const res = await signIn("email-otp", { email: email.trim(), code, redirect: false }).catch(() => null);
    if (res?.ok && !res.error) {
      const target = callbackUrl();
      window.location.href = target === "/" ? "/bookings-schedule" : target;
      return;
    }
    setBusy(false);
    setError("รหัสไม่ถูกต้องหรือหมดอายุ กรุณาลองใหม่หรือขอรหัสใหม่");
  };

  return (
    <form
      className="login__external"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        if (sent) submitCode();
        else requestCode();
      }}
    >
      <div className="login__divider">หรือ</div>

      {error && <p className="alert alert--error" role="alert">{error}</p>}

      {!sent ? (
        <>
          <label className="login__label" htmlFor="external-email">ล็อกอินด้วยอีเมล แบบรหัสผ่านใช้ครั้งเดียว</label>
          <input
            id="external-email"
            className="login__input"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="example@email.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError("");
            }}
          />
          <button type="submit" className="btn btn--outlined btn--block" disabled={busy || !email.trim()}>
            {busy ? "กำลังส่งรหัส…" : "เข้าสู่ระบบ"}
          </button>
        </>
      ) : (
        <>
          <p className="login__sent" role="status">
            หาก {email.trim()} มีสิทธิ์ใช้งาน ระบบได้ส่งรหัสไปแล้ว รหัสใช้ได้ภายใน 10 นาที
          </p>
          <label className="login__label" htmlFor="external-code">รหัส 6 หลัก</label>
          <input
            id="external-code"
            ref={codeRef}
            className="login__input login__input--code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            // No maxLength: it would cut a pasted "123 456" before the space is removed.
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
              setError("");
            }}
          />
          <button type="submit" className="btn btn--filled btn--block" disabled={busy}>
            {busy ? "กำลังตรวจสอบ…" : "เข้าสู่ระบบ"}
          </button>
          <div className="login__links">
            <button type="button" onClick={requestCode} disabled={busy || wait > 0}>
              {wait > 0 ? `ขอรหัสใหม่ได้ใน ${wait} วินาที` : "ขอรหัสใหม่"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSent(false);
                setError("");
              }}
            >
              เปลี่ยนอีเมล
            </button>
          </div>
        </>
      )}
    </form>
  );
}
