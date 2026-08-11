import Link from 'next/link';
import ProfileAnamnesisClient from '../profile-anamnesis-client';

export default function WorkspacePage() {
  return <><nav aria-label="Navegación secundaria" style={{ position: 'sticky', top: 0, zIndex: 20, display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '.65rem 1rem', background: '#07100ef2', borderBottom: '1px solid #263a32' }}><Link href="/editorial" style={{ color: '#d9ff70', fontWeight: 750 }}>← Volver a Hoy</Link><Link href="/" style={{ color: '#a9bab4' }}>Cambiar de Impulse</Link></nav><ProfileAnamnesisClient /></>;
}
