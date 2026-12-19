/* Datos compartidos para la votación de Mejor Administrador */
window.ADMIN_DEFAULT_ENDPOINT = '';

window.ADMIN_CANDIDATES = [
  { code: 'ML001', name: 'VICENTE' },
  { code: 'ML002', name: 'NICOLE' },
  { code: 'ML003', name: 'JOMAIRA' },
  { code: 'ML004', name: 'VIVIANA' },
  { code: 'ML005', name: 'FABIAN' },
  { code: 'ML006', name: 'MARIA JOSE' },
  { code: 'ML007', name: 'BRIGETTE' },
  { code: 'ML008', name: 'DIANA' },
  { code: 'ML009', name: 'KARLA' },
  { code: 'ML010', name: 'TATIANA' },
  { code: 'ML011', name: 'KETY' },
  { code: 'ML012', name: 'CINTHYA' },
  { code: 'ML013', name: 'GABRIELA' },
  { code: 'ML015', name: 'ANDREA' },
  { code: 'ML016', name: 'KARINA' },
  { code: 'ML017', name: 'ANA' },
  { code: 'ML018', name: 'BELEN' },
  { code: 'ML019', name: 'DANIELA' },
  { code: 'ML020', name: 'JENNY' },
  { code: 'ML021', name: 'EVELYN' },
  { code: 'ML022', name: 'JOHANA' },
  { code: 'ML023', name: 'XIMENA' },
  { code: 'ML024', name: 'MONICA' },
  { code: 'ML025', name: 'ALFONSO' },
  { code: 'ML026', name: 'ALEXIS' },
  { code: 'ML027', name: 'JACKSON' },
  { code: 'ML028', name: 'FAUSTO' },
  { code: 'ML029', name: 'ROMINA' },
  { code: 'MC002', name: 'YESICA' },
  { code: 'MC003', name: 'AMANDA' },
  { code: 'MZAM', name: 'JEAMPIER' },
  { code: 'MYAN', name: 'INES' },
  { code: 'MZUM', name: 'EDISO' }
];

window.formatAdminLabel = function (item) {
  return item.code ? `${item.code} ${item.name}` : item.name;
};

window.parseAdminLine = function (line) {
  const clean = String(line || '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const parts = clean.split(' ');
  if (parts.length >= 2 && /^[A-Z0-9]{2,8}$/i.test(parts[0])) {
    return {
      code: parts[0].toUpperCase(),
      name: parts.slice(1).join(' ').toUpperCase()
    };
  }
  return {
    code: clean.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 12),
    name: clean.toUpperCase()
  };
};
