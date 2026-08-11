import Link from 'next/link';
import ProfileAnamnesisClient from '../profile-anamnesis-client';

export default function WorkspacePage() {
  return <><div style={{ position: 'sticky', top: 0, zIndex: 20, padding: '.55rem 1rem', background: '#07100ef2', borderBottom: '1px solid #263a32' }}><Link href="/" style={{ color: '#d9ff70', fontWeight: 750 }}>← Mis Impulsos</Link></div><ProfileAnamnesisClient /></>;
}
