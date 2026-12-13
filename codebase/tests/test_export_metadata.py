"""Metadata changes must leave delivery-owned bytes and privacy intact."""
from pathlib import Path
from types import SimpleNamespace
import json
import shutil
import numpy as np
import pytest
from PIL import Image
from hdr_finisher import export_metadata as metadata
from hdr_finisher.exporters import _PreparedExport, _execute_export, _write_sdr_jpeg, _write_sdr_png
from hdr_finisher.export_presets import ExportPresets, ExportPreset, ExportVersion
from hdr_finisher.library_thumbnail_codec import encode
from hdr_finisher.models import ExportSettings

@pytest.fixture
def source(tmp_path):
    try:
        metadata.command()
    except ValueError:
        pytest.skip("Run tools/fetch_exiftool.py to install the pinned metadata helper.")
    path=tmp_path/"source.jpg"
    Image.new("RGB",(32,24)).save(path)
    metadata.helper().execute("-overwrite_original","-Artist=Original","-Copyright=Original rights",
        "-DateTimeOriginal=2020:01:02 03:04:05","-GPSLatitude=12","-GPSLatitudeRef=N",
        "-GPSLongitude=45","-GPSLongitudeRef=E","-EXIF:SerialNumber=camera-private",
        "-EXIF:LensSerialNumber=lens-private","-EXIF:OwnerName=owner-private",
        "-XMP-dc:Title=Source title","-XMP-photoshop:City=Private city",str(path))
    return path

@pytest.mark.slow
@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format",["jpeg_ultrahdr","sdr_png"])
@pytest.mark.parametrize("policy",["none","copyright","all_except_location","all_including_location"])
def test_policies_templates_and_delivery_bytes(source,tmp_path,format,policy):
    baseline=tmp_path/("baseline.jpg" if format=="jpeg_ultrahdr" else "baseline.png")
    if format=="jpeg_ultrahdr":
        baseline.write_bytes(encode(np.full((24,32,3),.72,dtype=np.float32),np.full((24,32,3),.2,dtype=np.float32)))
    else:
        Image.new("RGB",(32,24),(20,60,120)).save(baseline)
    output=tmp_path/("out"+baseline.suffix)
    settings=ExportSettings(format=format,output_path=str(output),metadata_policy=policy,
        metadata_template={"title":"Photo {filename} {sequence}","caption":"Captured {capture_date}","creator":"Steve","copyright":"Mine"},metadata_sequence=7)
    result=_execute_export(SimpleNamespace(name="metadata fixture"),SimpleNamespace(source_path=source),settings,
        suffix=baseline.suffix,prepare=lambda:_PreparedExport(baseline.suffix,lambda p:shutil.copyfile(baseline,p),lambda p:None),
        success_message=lambda *_:"saved",failure_prefix=None)
    assert result.accepted,result.message
    assert metadata.delivery_fingerprint(output.read_bytes(),format)==metadata.delivery_fingerprint(baseline.read_bytes(),format)
    tags=json.loads(metadata.helper().execute("-j","-Title","-Description","-Artist","-Copyright","-GPSLatitude","-LensSerialNumber",str(output)))[0]
    assert tags["Title"]=="Photo source 7"
    assert tags["Description"]=="Captured 2020-01-02"
    assert tags["Artist"]=="Steve" and tags["Copyright"]=="Mine"
    assert ("GPSLatitude" in tags)==(policy=="all_including_location")
    assert ("LensSerialNumber" in tags)==policy.startswith("all_")
    # Explicit privacy overrides the otherwise most permissive policy.
    settings.metadata_policy="all_including_location";settings.metadata_strip_location=True;settings.metadata_strip_serials=True
    metadata.write_metadata(output,SimpleNamespace(source_path=source),settings)
    tags=json.loads(metadata.helper().execute("-j","-GPS:all","-SerialNumber","-LensSerialNumber","-OwnerName","-City",str(output)))[0]
    assert set(tags)=={"SourceFile"}


@pytest.mark.slow
@pytest.mark.needs_native_helper
def test_batch_preset_keeps_privacy_per_version_after_cancel_and_reopen(source, tmp_path):
    from hdr_finisher.batch_export import export_photo

    original = source.read_bytes()
    photo = {"path": str(source), "source_path": str(source), "copy_name": ""}
    versions = []
    for name, private in (("Public", True), ("Archive", False)):
        settings = ExportSettings(
            format="sdr_png", metadata_policy="all_including_location",
            metadata_template={"title": "{filename} {sequence}", "caption": "Taken {capture_date}",
                               "creator": "Photographer", "copyright": "Studio"},
            metadata_strip_location=private, metadata_strip_serials=private,
        )
        versions.append(ExportVersion(name=name, settings=settings))
    library = tmp_path / "presets"
    ExportPresets(library).save(ExportPreset(name="Print", versions=versions))

    def run(directory, sequence, stop):
        directory.mkdir()
        [preset] = ExportPresets(library).list()
        published = []
        results = export_photo(photo, preset, directory, sequence,
                               progress=lambda rows: published.append(len(rows)),
                               cancelled=lambda: stop and bool(published))
        assert [r["version"] for r in results] == (["Public"] if stop else ["Public", "Archive"])
        assert all(r["outcome"] == "exported" for r in results), results
        assert sorted(directory.iterdir()) == sorted(Path(r["output_path"]) for r in results)
        for row in results:
            [tags] = json.loads(metadata.helper().execute(
                "-j", "-Title", "-Description", "-Artist", "-Copyright", "-GPS:all",
                "-SerialNumber", "-LensSerialNumber", "-OwnerName", "-City", row["output_path"]))
            assert tags["Title"] == f"source {sequence}"
            assert tags["Description"] == "Taken 2020-01-02"
            assert tags["Artist"] == "Photographer"
            assert tags["Copyright"] == "Studio"
            if row["version"] == "Public":
                assert set(tags) == {"SourceFile", "Title", "Description", "Artist", "Copyright"}
            else:
                assert {"GPSLatitude", "GPSLongitude", "SerialNumber", "LensSerialNumber",
                        "OwnerName", "City"} <= tags.keys()
        assert source.read_bytes() == original

    run(tmp_path / "interrupted", 3, True)
    run(tmp_path / "completed", 4, False)


def test_template_privacy_preset_roundtrip(tmp_path):
    settings=ExportSettings(metadata_policy="all_including_location",metadata_template={"title":"{filename} {sequence}","caption":"{capture_date}"},metadata_strip_location=True,metadata_strip_serials=True)
    presets=ExportPresets(tmp_path);preset=ExportPreset(name="Metadata",versions=[ExportVersion(settings=settings)])
    presets.save(preset)
    assert presets.list()[0].versions[0].settings==settings


def test_missing_helper_fails_without_publishing(monkeypatch,tmp_path):
    monkeypatch.setattr(metadata,"bundled_binary_dir",lambda:tmp_path)
    monkeypatch.setattr(metadata,"runtime_binary_dir",lambda:tmp_path)
    with pytest.raises(ValueError,match="Bundled ExifTool is missing"):
        metadata.command()


@pytest.mark.needs_native_helper
@pytest.mark.parametrize("format", ["sdr_png", "sdr_jpeg"])
def test_copy_all_cannot_import_conflicting_colour_or_sampling_tags(source, tmp_path, format):
    tool = metadata.helper()
    conflicting = {
        "XMP-photoshop:ColorMode": "4",
        "XMP-photoshop:ICCProfileName": "Unrelated source profile",
        "XMP-tiff:PhotometricInterpretation": "6",
        "XMP-tiff:YCbCrSubSampling": "2 1",
        "XMP-tiff:Compression": "6",
        "XMP-tiff:BitsPerSample": "8 8 8",
        "EXIF:YCbCrPositioning": "2",
    }
    tool.execute("-overwrite_original", "-n", *(f"-{tag}={value}" for tag, value in conflicting.items()), str(source))
    query = ("-j", "-G1", *(f"-{tag}" for tag in conflicting))
    def read(path):
        return json.loads(tool.execute(*query, str(path)))[0]

    assert len(read(source)) == len(conflicting) + 1
    assert read(source)["IFD0:YCbCrPositioning"] == "Co-sited"

    rgb = np.broadcast_to(np.array([.2, .5, .7], dtype=np.float32), (24, 32, 3))
    if format == "sdr_png":
        output = tmp_path / "delivered.png"
        _write_sdr_png(output, rgb, bit_depth=16, dithering="off", exif_payload=None)
    else:
        output = tmp_path / "delivered.jpg"
        _write_sdr_jpeg(output, rgb, quality=90, chroma_subsampling="444", dithering="off", exif_payload=None)
    before = output.read_bytes()
    metadata.write_metadata(output, SimpleNamespace(source_path=source),
        ExportSettings(format=format, metadata_policy="all_including_location"))
    copied = read(output)
    # ExifTool may create the default EXIF value when it creates a new IFD.
    assert copied.pop("IFD0:YCbCrPositioning", "Centered") == "Centered"
    assert set(copied) == {"SourceFile"}
    assert metadata.delivery_fingerprint(output.read_bytes(), format) == metadata.delivery_fingerprint(before, format)
    tags = json.loads(tool.execute("-j", "-G1", "-Title", "-ColorType", "-BitDepth", "-YCbCrSubSampling", str(output)))[0]
    assert tags["XMP-dc:Title"] == "Source title"
    if format == "sdr_png":
        assert tags["PNG:ColorType"] == "RGB"
        assert tags["PNG:BitDepth"] == 16
    else:
        assert tags["File:YCbCrSubSampling"] == "YCbCr4:4:4 (1 1)"
