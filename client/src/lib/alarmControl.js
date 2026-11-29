// What the arm/disarm control shows for a device. Pure, so it is unit-tested.
// Two different facts are never mixed up: `state` is what the board last REPORTED (armed | alarm | not armed |
// disarmed), `desired` is what the dashboard ASKED for. They differ for a few seconds after a click.
export function alarmControl(device) {
  if (!device.controllable) return null
  const wantDisarmed = device.desired === 'disarmed'
  const reportedDisarmed = device.state === 'disarmed'

  if (!device.online) {
    return {
      action: wantDisarmed ? 'armed' : 'disarmed',
      label: wantDisarmed ? 'Arm' : 'Disarm',
      disabled: true,
      note: wantDisarmed ? 'Offline. It re-arms itself within 30 s of losing the server.' : 'Offline: cannot be changed.',
      waiting: false,
    }
  }
  // The board hasn't caught up with the last click yet (it polls every ~3 s).
  const waiting = wantDisarmed !== reportedDisarmed
  let note = null
  if (waiting) note = wantDisarmed ? 'Waiting for the board to disarm…' : 'Waiting for the board to arm…'
  else if (!wantDisarmed && device.state === 'not armed') {
    note = 'Not armed: the beam was not detected. Aim the laser at the sensor, then Disarm and Arm again.'
  }
  return {
    action: wantDisarmed ? 'armed' : 'disarmed',
    label: wantDisarmed ? 'Arm' : device.state === 'alarm' ? 'Silence and disarm' : 'Disarm',
    disabled: false,
    note,
    waiting,
  }
}
