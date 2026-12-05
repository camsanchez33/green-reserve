// /admin/inquiries/calls — the calls list is the strip at the top of Pipeline (Cam 2026-12-05); this address opens it
// with every call and the past calls shown. A call's own address, /admin/inquiries/calls/<id>, is unchanged.
import { redirect } from 'next/navigation';

export default function CallsPage() {
  redirect('/admin/inquiries?tab=calls');
}
