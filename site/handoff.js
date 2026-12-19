// Browser-only handoff. All inputs pass through the same verified loader as the viewers.
;(() => {
 const button = document.getElementById('pack')
 const status = document.getElementById('packStatus')
 const encode = text => new TextEncoder().encode(text)
 const assets = [
  'Photonion-A1-detailed.ifc', 'Photonion-A1-detailed.glb', 'Photonion-Garage-A1.pdf', 'NOTICE.txt',
  'Pipe-end review/Photonion.ifc', 'Pipe-end review/Ends.bcfzip', 'Pipe-end review/Ends.csv',
  'Evidence/Nearest-surfaces.csv', 'Evidence/Diameter-register.csv', 'Evidence/Section-measurements.csv',
  'Evidence/Service-gaps.csv', 'Evidence/Service-checks.csv', 'Evidence/Openings.csv', 'Evidence/Detail-schedule.csv'
 ]
 const base = new URL('./', location.href).href.replaceAll(',', '%2C')
 const guide = [
  'PHOTONION   /   GARAGE A1                                      WALTER AEC',
  'Public benchmark   |   Coordination review   |   December 2026',
  '',
  '01   Open Photonion-A1-detailed.ifc for the 674-element model.',
  '     Use the GLB for a visual check. Both show the same scene.',
  '     Check units and local coordinates before linking the IFC into a project.',
  '     Each row of Evidence/Nearest-surfaces.csv identifies an IFC element.',
  '     Scan and model comparison   ' + base + '#/a1',
  '',
  '02   Review the 14 open ends in a separate coordination session.',
  '     The BCF in Pipe-end review names the base file Photonion.ifc.',
  '     Keep that earlier model separate to avoid duplicate geometry.',
  '     Open the final column in Ends.csv to see each end in the viewer.',
  '     The 300 mm count in the CSV includes all survey returns. The viewer',
  '     and BCF count the subset used for reconstruction within the same radius.',
  '',
  '03   Check the evidence before accepting dimensions.',
  '     Diameter-register.csv separates model values from repeatable outside',
  '     diameter estimates. Visible surfaces may include insulation.',
  '     Service-gaps.csv links to 35 candidate locations for manual inspection.',
  '     Pipe section   ' + base + '#/a1?part=PIP-011&station=28&view=pipe',
  '',
  '04   Open Evidence/Bay-review.csv to see the seven overhead checks.',
  '     A negative margin flags an item below the example 2,400 mm height.',
  '     Set your own height in the study and export the relevant BCF there.',
  '     Clearance   ' + base + '#/clearance',
  '',
  'Links require the hosted site. Personal notes and review decisions stay in',
  'the browser. This pack contains public evaluation data only. It does not',
  'certify completeness, survey accuracy, regulatory compliance or fabrication.',
  'Keep NOTICE.txt with the files. SHA256SUMS.txt covers the exported bytes.'
 ].join('\r\n')

 function bayReview(study) {
  const rows = ['bay,minimum_z_mm,example_height_mm,margin_mm,limiting_elements,review_url']
  for (const {id, minimum} of study.bays) {
   const z = Math.round(1000 * minimum.xyz[2])
   rows.push([id, z, 2400, z - 2400, minimum.ids.join(' '), base + '#/clearance?bay=' + encodeURIComponent(id) + '&limit=2400'].join(','))
  }
  return encode('\uFEFF' + rows.join('\r\n') + '\r\n')
 }

 // ZIP store for the fixed, small bundle. Binary entries stay byte-exact.
 const crcTable = Uint32Array.from({length:256}, (_, v) => {
  for (let i = 0; i < 8; i++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0)
  return v
 })
 function zip(files) {
  const word = (v, bytes=2) => {
   const t = new DataView(new ArrayBuffer(bytes))
   if (bytes === 4) t.setUint32(0, v, true)
   else t.setUint16(0, v, true)
   return t.buffer
  }
  const long = v => word(v, 4)
  const local = [], central = []
  const date = new Date()
  const day = ((date.getFullYear()-1980)<<9) | ((date.getMonth()+1)<<5) | date.getDate()
  const time = (date.getHours()<<11) | (date.getMinutes()<<5) | (date.getSeconds()>>1)
  let offset = 0
  for (const [path, data] of files) {
   const name = encode(path)
   let c = -1
   for (let i = 0; i < data.length; i++) c = (c >>> 8) ^ crcTable[(c ^ data[i]) & 255]
   const common = [word(20), word(0x800), word(0), word(time), word(day), long(~c), long(data.length),
                   long(data.length), word(name.length), word(0)]
   local.push(long(0x04034b50), ...common, name, data)
   central.push(long(0x02014b50), word(20), ...common, word(0), word(0), word(0), long(0), long(offset), name)
   offset += 30 + name.length + data.length
  }
  const directory = new Blob(central)
  return new Blob([...local, directory, long(0x06054b50), word(0), word(0), word(files.length), word(files.length),
                   long(directory.size), long(offset), word(0)], {type:'application/zip'})
 }

 button.addEventListener('click', async () => {
  if (button.disabled) return
  button.disabled = true
  button.setAttribute('aria-busy', 'true')
  try {
   if (!crypto.subtle) throw Error('Open this site over HTTPS to verify the pack.')
   status.textContent = 'Preparing the model and review files…'
   const study = await embedded('complete.json')
   const files = [['START-HERE.txt', encode(guide)], ['Evidence/Bay-review.csv', bayReview(study)]]
   for (const name of assets) {
    const file = name.split('/').pop()
    const path = file === 'NOTICE.txt' || file.endsWith('.pdf') ? file : 'data/garage/' + file
    status.textContent = 'Checking file ' + (files.length - 1) + ' of ' + assets.length + ' · ' + file
    files.push([name, new Uint8Array(await embedded(path, 'arrayBuffer'))])
   }
   const hashes = []
   for (const [name, data] of files) hashes.push(hex(await crypto.subtle.digest('SHA-256', data)) + '  ' + name)
   files.push(['SHA256SUMS.txt', encode(hashes.join('\n') + '\n')])
   const blob = zip(files)
   const a = document.createElement('a')
   a.download = 'Photonion-A1-review.zip'
   a.href = URL.createObjectURL(blob)
   document.body.append(a)
   a.click()
   a.remove()
   setTimeout(() => URL.revokeObjectURL(a.href), 60000)
   status.textContent = 'ZIP ready · ' + (blob.size / 1e6).toFixed(1) + ' MB · Open START-HERE.txt first.'
  } catch (e) {
   status.textContent = 'Unable to prepare the ZIP. ' + e.message + ' You can also download individual files.'
  } finally {
   button.disabled = false
   button.removeAttribute('aria-busy')
  }
 })
})()
