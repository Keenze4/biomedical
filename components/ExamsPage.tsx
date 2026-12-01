'use client';

export default function ExamsPage({ onBack }: { onBack: () => void }) {
  return (
    <div style={{ padding: '16px', fontFamily: 'sans-serif' }}>
      <button
        onClick={onBack}
        style={{
          padding: '8px 14px',
          border: '1px solid #333',
          background: '#fff',
          cursor: 'pointer',
          fontWeight: 600,
          marginBottom: '24px',
        }}
      >
        ← Menu
      </button>

      <div
        style={{
          maxWidth: '420px',
          margin: '60px auto',
          padding: '32px 24px',
          border: '3px solid #000',
          background: '#f9fafb',
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: '40px', marginBottom: '12px' }}>📋</div>
        <h2 style={{ margin: '0 0 8px 0', fontSize: '20px' }}>Exams</h2>
        <p style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#374151' }}>
          Open on Friday
        </p>
      </div>
    </div>
  );
}