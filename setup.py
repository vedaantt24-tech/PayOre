from setuptools import find_packages, setup

from payore import __version__

setup(
	name="payore",
	version=__version__,
	packages=find_packages(),
	include_package_data=True,
)
